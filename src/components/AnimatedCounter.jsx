import { useEffect, useRef, useState } from "react";

const defaultFormat = (value) => new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
}).format(Math.round(value));

export default function AnimatedCounter({
  value,
  format = defaultFormat,
  prefersReducedMotion = false,
  duration = 480,
}) {
  const target = Number(value);
  const canAnimate = (
    typeof window !== "undefined" &&
    typeof window.requestAnimationFrame === "function" &&
    !prefersReducedMotion
  );
  const [displayValue, setDisplayValue] = useState(() => (
    canAnimate ? 0 : target
  ));
  const displayValueRef = useRef(displayValue);

  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;

    if (prefersReducedMotion || typeof window.requestAnimationFrame !== "function") {
      if (
        typeof window.requestAnimationFrame === "function" &&
        displayValueRef.current !== target
      ) {
        const frameId = window.requestAnimationFrame(() => {
          displayValueRef.current = target;
          setDisplayValue(target);
        });
        return () => window.cancelAnimationFrame(frameId);
      }

      displayValueRef.current = target;
      return undefined;
    }

    const startValue = displayValueRef.current;
    if (startValue === target) return undefined;

    let frameId;
    let startTime;
    const animate = (timestamp) => {
      if (startTime === undefined) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      const easedProgress = 1 - ((1 - progress) ** 3);
      const nextValue = startValue + ((target - startValue) * easedProgress);

      displayValueRef.current = progress === 1 ? target : nextValue;
      setDisplayValue(displayValueRef.current);

      if (progress < 1) frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [duration, prefersReducedMotion, target]);

  if (!Number.isFinite(target)) {
    return <span aria-live="off">—</span>;
  }

  const visibleValue = canAnimate ? displayValue : target;

  return (
    <span aria-label={format(target)} aria-live="off">
      {format(visibleValue)}
    </span>
  );
}
