import { useEffect, useState } from "react";

export function useResendCountdown(deadline) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!deadline || deadline <= Date.now()) return;
    const interval = setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= deadline) clearInterval(interval);
    }, 250);
    return () => clearInterval(interval);
  }, [deadline]);
  return Math.max(0, Math.ceil(((deadline || 0) - now) / 1000));
}
