import { useEffect, useRef, useState } from 'preact/hooks';
import { formatCents } from './money';

/** Text that saves on blur/Enter, reverts on Escape. */
export function InlineText(props: { value: string; onSave: (v: string) => void; label: string }) {
  const [v, setV] = useState(props.value);
  useEffect(() => setV(props.value), [props.value]);
  const commit = () => {
    const t = v.trim();
    if (!t) setV(props.value);
    else if (t !== props.value) props.onSave(t);
  };
  return (
    <input
      class="inline-text"
      type="text"
      aria-label={props.label}
      value={v}
      onInput={(e) => setV(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setV(props.value);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

/** Short-lived confirmation message. */
export function useFlash(): [string | null, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<number | undefined>(undefined);
  const show = (m: string) => {
    setMsg(m);
    clearTimeout(t.current);
    t.current = window.setTimeout(() => setMsg(null), 2500);
  };
  useEffect(() => () => clearTimeout(t.current), []);
  return [msg, show];
}

export function Amount({ cents }: { cents: number | null }) {
  if (cents === null) return <span class="muted">—</span>;
  return <span class={cents < 0 ? 'neg' : ''}>{formatCents(cents)}</span>;
}
