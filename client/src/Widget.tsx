import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { widgetId } from "./spaceTarget";
import { Glance, WidgetFrame } from "./widget-kit";

export function Widget() {
  const watch = useQuery({ queryKey: ["watch"], queryFn: () => api.getWatch({}) });
  const snapshot = watch.data?.snapshot ?? null;
  const kp = snapshot?.kpLatest ?? null;
  const closest = snapshot?.asteroids.length
    ? [...snapshot.asteroids].sort((a, b) => a.lunar - b.lunar)[0]
    : undefined;

  const level =
    kp === null
      ? undefined
      : kp >= 5
        ? `G${Math.min(5, Math.floor(kp) - 4)} storm`
        : kp >= 4
          ? "Active"
          : "Quiet";
  const tone = kp === null ? undefined : kp >= 7 ? "alert" : kp >= 4 ? "warn" : "ok";

  return (
    <WidgetFrame surface>
      <div data-widget={widgetId ?? "default"} style={{ display: "contents" }}>
        <Glance
          label="Kp index"
          value={kp === null ? "–" : kp.toFixed(1)}
          tone={tone}
          level={level}
          caption={
            closest
              ? `Closest ${closest.lunar.toFixed(1)} LD`
              : watch.isPending
                ? "Loading readings…"
                : "Open to fetch readings"
          }
          rows={snapshot?.asteroids
            .slice()
            .sort((a, b) => a.lunar - b.lunar)
            .slice(0, 4)
            .map((a) => ({
              id: a.id,
              title: a.name,
              detail: `${a.lunar.toFixed(1)} LD`,
            }))}
          note={
            snapshot?.flareClass
              ? `Solar X-ray output is ${snapshot.flareClass}-class right now.`
              : undefined
          }
        />
      </div>
    </WidgetFrame>
  );
}
