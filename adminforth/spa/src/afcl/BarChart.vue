<template>
  <div class="-mb-2" ref="chart"></div>
</template>

<script setup lang="ts">
import type ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import { ref, type Ref, watch, computed, onUnmounted } from 'vue';
import { CHART_COLORS, chartEvents, mergeChartOptions } from './chartUtils';
type ApexChartsConstructor = new (el: Element, options: any) => ApexCharts;

const chart: Ref<HTMLDivElement | null> = ref(null);

const props = defineProps<{
  data: {
    x: string,
    [key: string]: any,
  }[],
  series: {
    name: string,
    fieldName: string,
    color?: string,
  }[],
  options: ApexOptions,
}>();



const optionsBase = {
  chart: {
    events: chartEvents,
    sparkline: {
      enabled: false,
    },
    type: "bar",
    width: "100%",
    // height: 150,
    toolbar: {
      show: false,
    }
  },
  fill: {
    opacity: 1,
  },
  plotOptions: {
    bar: {
      horizontal: false,
      columnWidth: "80%",
      borderRadiusApplication: "end",
      borderRadiusWhenStacked: 'last',
      borderRadius: 5,
      dataLabels: {
        position: "top",
      },
    },
  },
  legend: {
    show: false,
    position: "bottom",
  },
  dataLabels: {
    enabled: false,
  },
  tooltip: {
    shared: true,
    intersect: false,
    formatter: function (value: any) {
      return value
    },
  },
  xaxis: {
    labels: {
      show: false,
      style: {
        fontFamily: "'Geist Variable', ui-sans-serif, sans-serif",
        cssClass: 'text-xs font-normal fill-gray-500 dark:fill-gray-400'
      },
      formatter: function (value: any) {
        return value
      }
    },
    categories: [],
    axisTicks: {
      show: false,
    },
    axisBorder: {
      show: false,
    },
  },
  yaxis: {
    labels: {
      show: false,
      style: {
        fontFamily: "'Geist Variable', ui-sans-serif, sans-serif",
        cssClass: 'text-xs font-normal fill-gray-500 dark:fill-gray-400'
      }
    }
  },
  grid: {
    show: false,
    strokeDashArray: 4,
    padding: {
      left: 4, // 4 seams to be a safe value, otherwise labels overlap somewhy
      right: 3,
      top: 3,
      bottom: 4,
      // top: -20
    },
  },
};

const options = computed(() => {
  if (props.data?.length > 0) {
    props.series.forEach((s) => {
      if (props.data[0][s.fieldName] === undefined) {
        throw new Error(`Field ${s.fieldName} not found even in first data point ${JSON.stringify(props.data[0])}, something is wrong`);
      }
    });
  }
  const options = {
    ...optionsBase,
   
    // shade and gradient take from first series
    series: props.series.map((s, index) => ({
      data: props.data?.map((item) => item[s.fieldName]) ?? [],
      ...s,
      color: s.color ?? CHART_COLORS[index],
    })),
    xaxis: {
      ...optionsBase.xaxis,
      categories: props.data?.map((item) => item.x) ?? [],
    },
  };

  mergeChartOptions(options, props.options);

  return options;
});

let apexChart: ApexCharts | null = null;
let ApexChartsCtor: ApexChartsConstructor | null = null;

watch(() => [options.value, chart.value], async (value) => {
  if (!value || !chart.value) {
    return;
  }

  if (!ApexChartsCtor) {
    const module = await import('apexcharts') as { default: ApexChartsConstructor };
    ApexChartsCtor = module.default;
  }

  if (apexChart) {
    apexChart.updateOptions(options.value);
  } else {
    apexChart = new ApexChartsCtor(chart.value, options.value);
    apexChart.render();
  }
});

onUnmounted(() => {
  if (apexChart) {
    apexChart.destroy();
  }
});
</script>