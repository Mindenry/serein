<script setup lang="ts">
const props = defineProps<{ data: Array<{ date: string; orderMinor: number; serviceMinor: number; totalMinor: number }> }>();

const W = 760;
const H = 240;
const PAD = { top: 16, right: 12, bottom: 30, left: 52 };
const plotW = W - PAD.left - PAD.right;
const plotH = H - PAD.top - PAD.bottom;

const maxValue = computed(() => {
  const max = Math.max(0, ...props.data.map((d) => Math.max(0, d.totalMinor)));
  if (max === 0) return 100000;
  const step = max > 50_000_000 ? 10_000_000 : max > 10_000_000 ? 2_000_000 : max > 2_000_000 ? 500_000 : max > 500_000 ? 100_000 : 10_000;
  return Math.ceil(max / step) * step;
});

const ticks = computed(() => [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({ ratio, value: maxValue.value * ratio })));

function compact(minor: number): string {
  const value = minor / 100;
  if (value >= 1_000_000) return `฿${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}m`;
  if (value >= 1000) return `฿${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
  return `฿${Math.round(value)}`;
}

const bars = computed(() => {
  const count = Math.max(1, props.data.length);
  const slot = plotW / count;
  const width = Math.min(34, Math.max(6, slot * 0.56));
  return props.data.map((day, index) => {
    const orderH = (Math.max(0, day.orderMinor) / maxValue.value) * plotH;
    const serviceH = (Math.max(0, day.serviceMinor) / maxValue.value) * plotH;
    const x = PAD.left + index * slot + (slot - width) / 2;
    const totalH = Math.max(0, orderH + serviceH);
    return {
      date: day.date,
      x,
      width,
      orderY: PAD.top + plotH - orderH,
      orderH,
      serviceY: PAD.top + plotH - orderH - serviceH,
      serviceH,
      totalH,
      totalMinor: day.totalMinor,
      showLabel: index === 0 || index === count - 1 || index % Math.ceil(count / 7) === 0,
      label: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' }).format(new Date(`${day.date}T12:00:00+07:00`)),
    };
  });
});

const hasData = computed(() => props.data.some((day) => day.totalMinor !== 0));
</script>

<template>
  <div class="chart-wrap">
    <div class="chart-legend" style="margin-bottom: 10px">
      <span><i style="background: var(--forest)" /> Orders</span>
      <span><i style="background: var(--bronze)" /> Services</span>
      <span v-if="!hasData" style="color: var(--muted)">No captured revenue in this period yet.</span>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" width="100%" role="img" :aria-label="`Revenue per day, ${data.length} days. Use the table or reports for exact values.`" style="height: auto">
      <g v-for="tick in ticks" :key="tick.ratio">
        <line
          :x1="PAD.left"
          :x2="W - PAD.right"
          :y1="PAD.top + plotH * (1 - tick.ratio)"
          :y2="PAD.top + plotH * (1 - tick.ratio)"
          stroke="#e7e4dc"
          stroke-width="1"
          :stroke-dasharray="tick.ratio === 0 ? undefined : '3 4'"
        />
        <text :x="PAD.left - 8" :y="PAD.top + plotH * (1 - tick.ratio) + 4" text-anchor="end" font-size="10" fill="#8f9289" font-family="IBM Plex Sans, sans-serif">
          {{ compact(tick.value) }}
        </text>
      </g>
      <g v-for="bar in bars" :key="bar.date">
        <rect v-if="bar.orderH > 0" :x="bar.x" :y="bar.orderY" :width="bar.width" :height="bar.orderH" rx="2" fill="#294c3d">
          <title>{{ bar.date }} · orders {{ compact(bar.totalMinor - 0) }} (stacked)</title>
        </rect>
        <rect v-if="bar.serviceH > 0" :x="bar.x" :y="bar.serviceY" :width="bar.width" :height="Math.max(0, bar.serviceH - 1)" rx="2" fill="#b18a61">
          <title>{{ bar.date }} · stacked revenue {{ compact(bar.totalMinor) }}</title>
        </rect>
        <text v-if="bar.showLabel" :x="bar.x + bar.width / 2" :y="H - 10" text-anchor="middle" font-size="10" fill="#8f9289" font-family="IBM Plex Sans, sans-serif">
          {{ bar.label }}
        </text>
      </g>
    </svg>
  </div>
</template>
