"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Laptop,
  MonitorSmartphone,
  Network,
  RefreshCw,
  Router,
  Search,
  ShieldAlert,
  Wifi,
} from "lucide-react";
import type {
  NetworkDevice,
  NetworkInterfaceInfo,
  ScanResult,
} from "@/types/network";

function RoleBadge({ role }: { role: NetworkDevice["role"] }) {
  if (role === "self") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
        <Laptop className="h-3 w-3" />
        Este dispositivo
      </span>
    );
  }
  if (role === "gateway") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 ring-1 ring-amber-500/30">
        <Router className="h-3 w-3" />
        Roteador
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/15 px-2.5 py-0.5 text-xs font-medium text-slate-300 ring-1 ring-slate-500/30">
      <MonitorSmartphone className="h-3 w-3" />
      Dispositivo
    </span>
  );
}

export default function HomePage() {
  const [isElectron, setIsElectron] = useState<boolean | null>(null);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [selectedCidr, setSelectedCidr] = useState<string>("");
  const [gateway, setGateway] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [copiedIp, setCopiedIp] = useState<string | null>(null);

  const runScan = useCallback(async (cidrOverride?: string) => {
    const api = window.networkAPI;
    if (!api) return;

    setScanning(true);
    setError(null);

    try {
      const target = cidrOverride ?? (selectedCidr || undefined);
      const result = await api.scanNetwork(target);
      setScanResult(result);
      if (result.interfaces?.length) {
        setInterfaces(result.interfaces);
      }
      if (result.gateway) {
        setGateway(result.gateway);
      }
      if (result.cidr && !cidrOverride && !selectedCidr) {
        setSelectedCidr(result.cidr);
      }
      if (!result.ok && result.error) {
        setError(result.error);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao escanear a rede local."
      );
    } finally {
      setScanning(false);
    }
  }, [selectedCidr]);

  useEffect(() => {
    const api = window.networkAPI;
    if (!api?.isElectron) {
      setIsElectron(false);
      return;
    }

    setIsElectron(true);
    (async () => {
      try {
        const info = await api.getInterfaces();
        setInterfaces(info.interfaces);
        setGateway(info.gateway);
        const firstCidr = info.interfaces[0]?.cidr || "";
        setSelectedCidr(firstCidr);
        if (firstCidr) {
          await runScan(firstCidr);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível ler as interfaces de rede."
        );
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredDevices = useMemo(() => {
    const list = scanResult?.devices ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return list;

    return list.filter((d) =>
      [d.ip, d.hostname, d.mac, d.vendor, d.role, d.source]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(term))
    );
  }, [scanResult, query]);

  const selfDevice = useMemo(
    () => scanResult?.devices.find((d) => d.role === "self") ?? null,
    [scanResult]
  );

  const handleCopyIp = async (ip: string) => {
    try {
      await navigator.clipboard.writeText(ip);
      setCopiedIp(ip);
      setTimeout(() => setCopiedIp((cur) => (cur === ip ? null : cur)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const formattedTime = scanResult?.scannedAt
    ? new Date(scanResult.scannedAt).toLocaleTimeString("pt-PT", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      {/* Header */}
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
            <Network className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-100">
              AdAll NetScanner
            </h1>
            <p className="text-sm text-slate-400">
              Dispositivos conectados na sua rede local
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {interfaces.length > 0 && (
            <select
              value={selectedCidr}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedCidr(next);
                runScan(next);
              }}
              disabled={scanning}
              aria-label="Selecionar sub-rede"
              className="rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-slate-200 outline-none focus:border-sky-500 disabled:opacity-50"
            >
              {interfaces.map((iface) => (
                <option key={`${iface.name}-${iface.ip}`} value={iface.cidr}>
                  {iface.name} · {iface.cidr}
                  {iface.isVirtual ? " (virtual)" : ""}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => runScan()}
            disabled={!isElectron || scanning}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${scanning ? "animate-spin" : ""}`} />
            {scanning ? "Escaneando..." : "Escanear rede"}
          </button>
        </div>
      </header>

      {/* Non-Electron notice */}
      {isElectron === false && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <p className="font-medium text-amber-100">
              Aberto fora do Electron (navegador comum)
            </p>
            <p className="mt-1 text-amber-200/80">
              Para escanear os dispositivos da sua rede local, execute a versão
              desktop com{" "}
              <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-xs text-amber-100">
                npm run dev
              </code>{" "}
              ou{" "}
              <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-xs text-amber-100">
                npm start
              </code>
              .
            </p>
          </div>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Summary cards */}
      <section className="mb-6 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-400">
            <Wifi className="h-3.5 w-3.5 text-sky-400" />
            Dispositivos
          </div>
          <p className="text-2xl font-semibold text-slate-100">
            {scanResult ? scanResult.devices.length : "—"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-400">
            Sub-rede
          </div>
          <p className="truncate font-mono text-lg font-medium text-slate-100">
            {scanResult?.cidr || selectedCidr || "—"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-400">
            Gateway
          </div>
          <p className="truncate font-mono text-lg font-medium text-amber-300">
            {gateway || "—"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-1 text-xs font-medium uppercase tracking-wider text-slate-400">
            Este PC
          </div>
          <p className="truncate font-mono text-lg font-medium text-emerald-300">
            {selfDevice?.ip || interfaces[0]?.ip || "—"}
          </p>
        </div>
      </section>

      {/* Search & status bar */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar por IP, nome, MAC ou fabricante..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900/80 py-2 pl-9 pr-3 text-sm text-slate-200 placeholder-slate-500 outline-none focus:border-sky-500"
          />
        </div>

        {scanResult && (
          <p className="text-xs text-slate-400">
            Método:{" "}
            <span className="font-mono text-slate-200">{scanResult.method}</span>{" "}
            · Duração:{" "}
            <span className="font-mono text-slate-200">
              {(scanResult.durationMs / 1000).toFixed(1)}s
            </span>
            {formattedTime && (
              <>
                {" "}
                · Último scan:{" "}
                <span className="font-mono text-slate-200">{formattedTime}</span>
              </>
            )}
          </p>
        )}
      </div>

      {/* Devices table */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/90 text-xs font-medium uppercase tracking-wider text-slate-400">
                <th className="px-4 py-3">IP</th>
                <th className="px-4 py-3">Nome / Hostname</th>
                <th className="px-4 py-3">MAC</th>
                <th className="px-4 py-3">Fabricante</th>
                <th className="px-4 py-3">Latência</th>
                <th className="px-4 py-3">Tipo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {scanning && filteredDevices.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-slate-400"
                  >
                    <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-sky-400" />
                    Procurando dispositivos na rede{" "}
                    <span className="font-mono text-slate-200">
                      {selectedCidr}
                    </span>
                    ...
                  </td>
                </tr>
              ) : filteredDevices.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-slate-500"
                  >
                    {scanResult
                      ? "Nenhum dispositivo encontrado com esse filtro."
                      : "Nenhum scan realizado ainda."}
                  </td>
                </tr>
              ) : (
                filteredDevices.map((device) => (
                  <tr
                    key={device.ip}
                    className="transition hover:bg-slate-800/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-100">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            device.role === "self"
                              ? "bg-emerald-400"
                              : device.role === "gateway"
                              ? "bg-amber-400"
                              : "bg-sky-400"
                          }`}
                        />
                        {device.ip}
                        <button
                          type="button"
                          onClick={() => handleCopyIp(device.ip)}
                          title="Copiar IP"
                          className="cursor-pointer rounded p-1 text-slate-500 transition hover:bg-slate-700/60 hover:text-slate-200"
                        >
                          {copiedIp === device.ip ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-200">
                      {device.hostname || (
                        <span className="text-slate-500">Desconhecido</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">
                      {device.mac || <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {device.vendor || (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-400">
                      {device.latency || (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <RoleBadge role={device.role} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
