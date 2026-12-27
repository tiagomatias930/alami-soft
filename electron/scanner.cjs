const os = require("os");
const dns = require("dns").promises;
const net = require("net");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

function ipToInt(ip) {
  return ip
    .split(".")
    .reduce((acc, octet) => ((acc << 8) + parseInt(octet, 10)) >>> 0, 0);
}

function intToIp(int) {
  return [
    (int >>> 24) & 255,
    (int >>> 16) & 255,
    (int >>> 8) & 255,
    int & 255,
  ].join(".");
}

function netmaskToCidrPrefix(netmask) {
  return netmask
    .split(".")
    .map((o) => parseInt(o, 10).toString(2))
    .join("")
    .replace(/0/g, "").length;
}

function getNetworkAddress(ip, netmask) {
  return intToIp((ipToInt(ip) & ipToInt(netmask)) >>> 0);
}

function isVirtualInterface(name) {
  return /^(docker|br-|veth|virbr|tun|tap|wg|vboxnet|vmnet|lo)/i.test(name);
}

function getInterfaces() {
  const raw = os.networkInterfaces();
  const interfaces = [];

  for (const [name, addrs] of Object.entries(raw)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      const prefix = netmaskToCidrPrefix(addr.netmask);
      const network = getNetworkAddress(addr.address, addr.netmask);
      // Cap scan prefix at /22 to avoid accidental massive scans
      const effectivePrefix = prefix < 22 ? 24 : prefix;
      const scanNetworkAddr =
        effectivePrefix === prefix
          ? network
          : getNetworkAddress(addr.address, "255.255.255.0");

      interfaces.push({
        name,
        ip: addr.address,
        mac: addr.mac && addr.mac !== "00:00:00:00:00:00" ? addr.mac.toUpperCase() : null,
        netmask: addr.netmask,
        cidr: `${scanNetworkAddr}/${effectivePrefix}`,
        isVirtual: isVirtualInterface(name),
      });
    }
  }

  // Sort non-virtual first
  interfaces.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
  return interfaces;
}

async function getDefaultGateway() {
  const platform = process.platform;
  try {
    if (platform === "linux") {
      const { stdout } = await execFileAsync("ip", ["-4", "route", "show", "default"], {
        timeout: 4000,
      });
      const match = stdout.match(/default via (\d+\.\d+\.\d+\.\d+)(?: dev (\S+))?/);
      if (match) {
        return { ip: match[1], iface: match[2] || null };
      }
    } else if (platform === "darwin") {
      const { stdout } = await execFileAsync("route", ["-n", "get", "default"], {
        timeout: 4000,
      });
      const ipMatch = stdout.match(/gateway:\s*(\d+\.\d+\.\d+\.\d+)/);
      const ifaceMatch = stdout.match(/interface:\s*(\S+)/);
      if (ipMatch) {
        return { ip: ipMatch[1], iface: ifaceMatch ? ifaceMatch[1] : null };
      }
    } else if (platform === "win32") {
      const { stdout } = await execFileAsync("route", ["print", "0.0.0.0"], {
        timeout: 4000,
      });
      const match = stdout.match(/0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)/);
      if (match) {
        return { ip: match[1], iface: null };
      }
    }
  } catch {
    // Ignore gateway detection failure
  }
  return { ip: null, iface: null };
}

async function hasCommand(cmd) {
  const checker = process.platform === "win32" ? "where" : "which";
  try {
    await execFileAsync(checker, [cmd], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function readArpTable() {
  const entries = new Map(); // ip -> { mac, state }
  const platform = process.platform;

  try {
    if (platform === "linux") {
      const { stdout } = await execFileAsync("ip", ["-4", "neigh", "show"], {
        timeout: 5000,
      });
      for (const line of stdout.split("\n")) {
        const match = line.match(
          /^(\d+\.\d+\.\d+\.\d+)\s+.*?(?:lladdr\s+([0-9a-fA-F:]{17}))?\s*(\S+)\s*$/
        );
        if (!match) continue;
        const ip = match[1];
        const mac = match[2] ? match[2].toUpperCase() : null;
        const state = match[3] || "UNKNOWN";
        if (state === "FAILED" || state === "INCOMPLETE") continue;
        entries.set(ip, { mac, state });
      }
      return entries;
    }

    const { stdout } = await execFileAsync("arp", ["-a"], { timeout: 5000 });
    for (const line of stdout.split("\n")) {
      const ipMatch = line.match(/(\d+\.\d+\.\d+\.\d+)/);
      const macMatch = line.match(/([0-9a-fA-F]{1,2}[:-]){5}[0-9a-fA-F]{1,2}/);
      if (!ipMatch) continue;
      const ip = ipMatch[1];
      const mac = macMatch
        ? macMatch[0]
            .replace(/-/g, ":")
            .split(":")
            .map((p) => p.padStart(2, "0"))
            .join(":")
            .toUpperCase()
        : null;
      if (mac === "FF:FF:FF:FF:FF:FF") continue;
      entries.set(ip, { mac, state: "REACHABLE" });
    }
  } catch {
    // ARP read unavailable
  }

  return entries;
}

function parseNmapOutput(stdout) {
  const hosts = [];
  const blocks = stdout.split(/\n(?=Nmap scan report for )/);

  for (const block of blocks) {
    const header = block.match(
      /^Nmap scan report for (?:(.+?) \()?(\d+\.\d+\.\d+\.\d+)\)?/m
    );
    if (!header) continue;

    const hostname = header[1] ? header[1].trim() : null;
    const ip = header[2];
    const macMatch = block.match(/MAC Address:\s*([0-9A-Fa-f:]{17})\s*(?:\(([^)]+)\))?/);
    const latencyMatch = block.match(/Host is up \(([^)]+) latency\)/);

    hosts.push({
      ip,
      hostname,
      mac: macMatch ? macMatch[1].toUpperCase() : null,
      vendor: macMatch && macMatch[2] ? macMatch[2].trim() : null,
      latency: latencyMatch ? latencyMatch[1] : null,
      source: "nmap",
    });
  }

  return hosts;
}

function tcpProbe(ip, port, timeoutMs = 220) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const done = (alive) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(alive);
    };

    socket.setTimeout(timeoutMs);
    socket.on("connect", () => done(true));
    socket.on("timeout", () => done(false));
    socket.on("error", (err) => {
      // ECONNREFUSED means the host actively responded with RST -> it's online!
      done(err && err.code === "ECONNREFUSED");
    });

    socket.connect(port, ip);
  });
}

async function fallbackSubnetSweep(cidr) {
  const [baseIp, prefixStr] = cidr.split("/");
  const prefix = parseInt(prefixStr, 10);
  const hostBits = 32 - prefix;
  const hostCount = Math.min(Math.pow(2, hostBits) - 2, 254);
  const baseInt = ipToInt(baseIp);

  const ips = [];
  for (let i = 1; i <= hostCount; i++) {
    ips.push(intToIp((baseInt + i) >>> 0));
  }

  const alive = [];
  const ports = [80, 443, 22, 445, 53, 8080];
  const concurrency = 40;

  for (let i = 0; i < ips.length; i += concurrency) {
    const batch = ips.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (ip) => {
        const checks = await Promise.all(ports.map((p) => tcpProbe(ip, p)));
        return checks.some(Boolean) ? ip : null;
      })
    );
    for (const ip of results) {
      if (ip) {
        alive.push({
          ip,
          hostname: null,
          mac: null,
          vendor: null,
          latency: null,
          source: "tcp-probe",
        });
      }
    }
  }

  return alive;
}

async function resolveHostname(ip) {
  try {
    const names = await Promise.race([
      dns.reverse(ip),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1000)),
    ]);
    return Array.isArray(names) && names.length > 0 ? names[0] : null;
  } catch {
    return null;
  }
}

async function scanNetwork(requestedCidr) {
  const startedAt = Date.now();
  const interfaces = getInterfaces();
  const gateway = await getDefaultGateway();

  const activeIface =
    interfaces.find((i) => i.cidr === requestedCidr) ||
    interfaces.find((i) => gateway.iface && i.name === gateway.iface) ||
    interfaces[0] ||
    null;

  if (!activeIface && !requestedCidr) {
    return {
      ok: false,
      error: "Nenhuma interface de rede IPv4 ativa encontrada.",
      interfaces,
      gateway: gateway.ip,
      devices: [],
      method: "none",
      durationMs: Date.now() - startedAt,
      scannedAt: new Date().toISOString(),
    };
  }

  const targetCidr = requestedCidr || activeIface.cidr;
  const deviceMap = new Map();
  let method = "arp";

  const nmapInstalled = await hasCommand("nmap");
  if (nmapInstalled) {
    method = "nmap";
    try {
      const { stdout } = await execFileAsync("nmap", ["-sn", "-T4", targetCidr], {
        timeout: 45000,
        maxBuffer: 1024 * 1024 * 4,
      });
      for (const host of parseNmapOutput(stdout)) {
        deviceMap.set(host.ip, host);
      }
    } catch {
      method = "tcp-probe";
      for (const host of await fallbackSubnetSweep(targetCidr)) {
        deviceMap.set(host.ip, host);
      }
    }
  } else {
    method = "tcp-probe";
    for (const host of await fallbackSubnetSweep(targetCidr)) {
      deviceMap.set(host.ip, host);
    }
  }

  // Merge ARP / neighbor cache after scan so we grab MAC addresses populated by the sweep
  const arpEntries = await readArpTable();
  for (const [ip, info] of arpEntries.entries()) {
    const existing = deviceMap.get(ip);
    if (existing) {
      if (!existing.mac && info.mac) existing.mac = info.mac;
    } else if (ip.startsWith(targetCidr.split(".").slice(0, 3).join(".") + ".")) {
      deviceMap.set(ip, {
        ip,
        hostname: null,
        mac: info.mac,
        vendor: null,
        latency: null,
        source: "arp",
      });
    }
  }

  // Ensure local machine is always listed
  if (activeIface) {
    const selfExisting = deviceMap.get(activeIface.ip);
    deviceMap.set(activeIface.ip, {
      ip: activeIface.ip,
      hostname: selfExisting?.hostname || os.hostname(),
      mac: selfExisting?.mac || activeIface.mac,
      vendor: selfExisting?.vendor || null,
      latency: selfExisting?.latency || "<1ms",
      source: selfExisting?.source || "local",
      isSelf: true,
    });
  }

  // Reverse DNS lookup for hosts missing a hostname (bounded concurrency)
  const hostsNeedingDns = Array.from(deviceMap.values()).filter((d) => !d.hostname);
  await Promise.all(
    hostsNeedingDns.map(async (device) => {
      const resolved = await resolveHostname(device.ip);
      if (resolved) device.hostname = resolved;
    })
  );

  // Finalize metadata & sort numerically by IP
  const devices = Array.from(deviceMap.values())
    .map((d) => {
      const isGateway = Boolean(gateway.ip && d.ip === gateway.ip);
      const isSelf = Boolean(d.isSelf || (activeIface && d.ip === activeIface.ip));
      const role = isSelf ? "self" : isGateway ? "gateway" : "device";
      return {
        ip: d.ip,
        hostname: d.hostname || null,
        mac: d.mac || null,
        vendor: d.vendor || null,
        latency: d.latency || null,
        role,
        source: d.source || method,
      };
    })
    .sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));

  return {
    ok: true,
    cidr: targetCidr,
    interface: activeIface,
    interfaces,
    gateway: gateway.ip,
    method,
    devices,
    durationMs: Date.now() - startedAt,
    scannedAt: new Date().toISOString(),
  };
}

module.exports = {
  getInterfaces,
  getDefaultGateway,
  scanNetwork,
};
