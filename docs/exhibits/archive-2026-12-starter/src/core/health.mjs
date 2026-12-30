export function createHealthCheck(serviceName = "galatea-core") {
  const startedAt = new Date().toISOString();
  return {
    service: serviceName,
    status: "ok",
    startedAt,
    check() {
      return {
        service: serviceName,
        ok: true,
        uptimeMs: Math.max(0, Date.now() - Date.parse(startedAt)),
      };
    },
  };
}
