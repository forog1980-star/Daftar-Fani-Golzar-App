import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
// Ensure D3's transition extension is registered on the same d3-selection instance.
import 'd3-transition';
import {
  Activity,
  ArrowUpLeft,
  FolderPlus,
  PieChart,
  Wallet,
} from 'lucide-react';
import {
  AppRoute,
  FinancialEvent,
  PaymentRecord,
  ProgressStatement,
  Project,
  ProjectBudget,
} from '../../types';
import { calculateGlobalFinancialLedger } from '../../utils/financialLedger';
import { formatAmount, formatPercent, toPersianDigits } from '../../utils/format';
import {
  computeTechnicalOfficeProjectMetrics,
  createEmptyCostControlLedger,
  ProjectCostControlLedger,
} from '../../modules/project-cost-control';

export type ProjectStatusBucketKey = 'active' | 'stopped' | 'completed';

interface StatusBucketItem {
  key: ProjectStatusBucketKey;
  label: string;
  count: number;
  percent: number;
  color: string;
  hoverColor: string;
  detail: string;
}

interface UtilizationBarItem {
  id: string;
  label: string;
  fullTitle: string;
  percent: number;
  paidAmount: number;
  baseCredit: number;
  remainingAmount: number;
  color: string;
  project?: Project;
}

interface D3AnalyticsOverviewProps {
  projects: Project[];
  budgets: ProjectBudget[];
  progressStatements: ProgressStatement[];
  payments?: PaymentRecord[];
  ledgersByProject?: Record<string, ProjectCostControlLedger>;
  financialEvents: FinancialEvent[];
  selectedBucket: ProjectStatusBucketKey | null;
  onSelectBucket: (bucket: ProjectStatusBucketKey | null) => void;
  onOpenProject: (project: Project) => void;
  onNavigate: (route: AppRoute) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getUtilizationColor(percent: number, hasCredit: boolean): string {
  if (!hasCredit || percent <= 0) return '#9AA2AE';
  if (percent > 100) return '#B83838';
  if (percent >= 85) return '#C67D24';
  if (percent >= 40) return '#2E7D32';
  return '#2D6EC4';
}

function formatPercentPersian(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '۰٪';
  const rounded = value >= 10 || Number.isInteger(value) ? Math.round(value) : Number(value.toFixed(1));
  return formatPercent(rounded);
}

function formatCompactRial(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000_000) {
    return `${toPersianDigits((amount / 1_000_000_000_000).toFixed(1))} همت`;
  }
  if (abs >= 1_000_000_000) {
    return `${toPersianDigits((amount / 1_000_000_000).toFixed(1))} میلیارد`;
  }
  if (abs >= 1_000_000) {
    return `${toPersianDigits((amount / 1_000_000).toFixed(1))} میلیون`;
  }
  return formatAmount(amount);
}

export const D3AnalyticsOverview: React.FC<D3AnalyticsOverviewProps> = ({
  projects,
  budgets,
  progressStatements,
  payments = [],
  ledgersByProject = {},
  financialEvents,
  selectedBucket,
  onSelectBucket,
  onOpenProject,
  onNavigate,
}) => {
  const donutSvgRef = useRef<SVGSVGElement | null>(null);
  const gaugeSvgRef = useRef<SVGSVGElement | null>(null);
  const barsContainerRef = useRef<HTMLDivElement | null>(null);
  const barsSvgRef = useRef<SVGSVGElement | null>(null);

  const [hoveredBucketKey, setHoveredBucketKey] = useState<ProjectStatusBucketKey | null>(null);
  const [barMode, setBarMode] = useState<'projects' | 'stages'>('projects');
  const [barsWidth, setBarsWidth] = useState<number>(420);
  const [hoveredBar, setHoveredBar] = useState<{
    item: UtilizationBarItem;
    x: number;
    y: number;
  } | null>(null);

  // Measure horizontal bars container responsively across Web, Windows, and Android
  useEffect(() => {
    const el = barsContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(240, Math.floor(el.getBoundingClientRect().width));
      setBarsWidth((prev) => (Math.abs(prev - next) > 2 ? next : prev));
    };

    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => updateWidth());
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // 1. Project distribution by status: Active / Stopped / Completed
  const statusData = useMemo(() => {
    const total = projects.length;
    const inProgress = projects.filter((p) => p.status === 'در حال اجرا').length;
    const withIssue = projects.filter((p) => p.status === 'دارای مشکل').length;
    const notStarted = projects.filter((p) => p.status === 'شروع‌نشده').length;

    const activeCount = inProgress + withIssue + notStarted;
    const stoppedCount = projects.filter((p) => p.status === 'متوقف').length;
    const completedCount = projects.filter((p) => p.status === 'تکمیل‌شده').length;

    const subParts: string[] = [];
    if (inProgress > 0) subParts.push(`${toPersianDigits(inProgress)} در حال اجرا`);
    if (withIssue > 0) subParts.push(`${toPersianDigits(withIssue)} دارای مشکل`);
    if (notStarted > 0) subParts.push(`${toPersianDigits(notStarted)} شروع‌نشده`);

    const buckets: StatusBucketItem[] = [
      {
        key: 'active',
        label: 'فعال',
        count: activeCount,
        percent: total > 0 ? (activeCount / total) * 100 : 0,
        color: '#2E7D32',
        hoverColor: '#24663B',
        detail: subParts.length > 0 ? subParts.join(' · ') : 'شامل در حال اجرا، دارای مشکل و شروع‌نشده',
      },
      {
        key: 'stopped',
        label: 'متوقف',
        count: stoppedCount,
        percent: total > 0 ? (stoppedCount / total) * 100 : 0,
        color: '#C67D24',
        hoverColor: '#A86416',
        detail: 'پروژه‌های متوقف‌شده',
      },
      {
        key: 'completed',
        label: 'تکمیل‌شده',
        count: completedCount,
        percent: total > 0 ? (completedCount / total) * 100 : 0,
        color: '#243B5A',
        hoverColor: '#1A2D46',
        detail: 'پروژه‌های خاتمه‌یافته و تحویل‌شده',
      },
    ];

    return { total, buckets };
  }, [projects]);

  // 2. Authoritative financial ledger & budget utilization metrics
  const budgetMetrics = useMemo(() => {
    const globalLedger = calculateGlobalFinancialLedger({
      projects,
      budgets,
      statements: progressStatements,
      payments,
      events: financialEvents,
    });

    let totalApprovedWork = 0;
    let totalSupervisorReadyStatements = 0;
    const projectItems: UtilizationBarItem[] = projects
      .map((project) => {
        const ledger = globalLedger.byProject[project.id];
        if (!ledger) return null;
        const budget = budgets.find((b) => b.projectId === project.id);
        const costLedger = ledgersByProject[project.id] ?? createEmptyCostControlLedger(project.id);
        const techMetrics = computeTechnicalOfficeProjectMetrics({
          project,
          budget,
          ledger: costLedger,
        });
        totalApprovedWork += techMetrics.actualApprovedWorkRial;
        totalSupervisorReadyStatements +=
          techMetrics.supervisorApprovedStatementsAmountRial +
          techMetrics.issuedOrSentStatementsAmountRial;

        const baseCredit =
          ledger.fundedCredit > 0
            ? ledger.fundedCredit
            : ledger.allocatedCredit > 0
              ? ledger.allocatedCredit
              : ledger.approvedCredit;
        const paidAmount = techMetrics.actualApprovedWorkRial;
        const percent = baseCredit > 0 ? (paidAmount / baseCredit) * 100 : 0;
        const remainingAmount = Math.max(0, baseCredit - paidAmount);

        return {
          id: project.id,
          label: project.title.length > 22 ? `${project.title.slice(0, 21)}…` : project.title,
          fullTitle: `${project.code} — ${project.title}`,
          percent,
          paidAmount,
          baseCredit,
          remainingAmount,
          color: getUtilizationColor(percent, baseCredit > 0),
          project,
        } as UtilizationBarItem;
      })
      .filter((item): item is UtilizationBarItem => item !== null)
      .sort((a, b) => {
        if (b.baseCredit !== a.baseCredit) return b.baseCredit - a.baseCredit;
        return b.percent - a.percent;
      });

    const totalBaseCredit = projectItems.reduce((sum, item) => sum + item.baseCredit, 0);
    const totalPaid = totalApprovedWork;
    const utilizationPct = totalBaseCredit > 0 ? (totalPaid / totalBaseCredit) * 100 : 0;
    const remainingCredit = Math.max(0, totalBaseCredit - totalPaid);

    const maxPipeline = Math.max(
      globalLedger.totalApprovedCredit,
      globalLedger.totalAllocatedCredit,
      globalLedger.totalFundedCredit,
      totalSupervisorReadyStatements,
      totalApprovedWork,
      1
    );

    const hasAnyFinancials =
      globalLedger.totalApprovedCredit > 0 ||
      globalLedger.totalAllocatedCredit > 0 ||
      globalLedger.totalFundedCredit > 0 ||
      totalSupervisorReadyStatements > 0 ||
      totalApprovedWork > 0;

    const stageItems: UtilizationBarItem[] = [
      {
        id: 'approved',
        label: 'اعتبار مصوب',
        fullTitle: 'جمع کل اعتبار مصوب پروژه‌ها',
        percent: hasAnyFinancials ? (globalLedger.totalApprovedCredit / maxPipeline) * 100 : 0,
        paidAmount: globalLedger.totalApprovedCredit,
        baseCredit: maxPipeline,
        remainingAmount: 0,
        color: '#243B5A',
      },
      {
        id: 'allocated',
        label: 'تخصیص‌یافته',
        fullTitle: 'جمع کل اعتبار تخصیص‌یافته',
        percent: hasAnyFinancials ? (globalLedger.totalAllocatedCredit / maxPipeline) * 100 : 0,
        paidAmount: globalLedger.totalAllocatedCredit,
        baseCredit: globalLedger.totalApprovedCredit || maxPipeline,
        remainingAmount: Math.max(0, globalLedger.totalApprovedCredit - globalLedger.totalAllocatedCredit),
        color: '#3B6EA5',
      },
      {
        id: 'funded',
        label: 'تأمین اعتبار',
        fullTitle: 'جمع کل اعتبار تأمین‌شده',
        percent: hasAnyFinancials ? (globalLedger.totalFundedCredit / maxPipeline) * 100 : 0,
        paidAmount: globalLedger.totalFundedCredit,
        baseCredit: globalLedger.totalApprovedCredit || maxPipeline,
        remainingAmount: Math.max(0, globalLedger.totalApprovedCredit - globalLedger.totalFundedCredit),
        color: '#298C74',
      },
      {
        id: 'supervisor-ready',
        label: 'تأیید ناظر / آماده صدور',
        fullTitle: 'جمع صورت‌وضعیت‌های تأیید ناظر، صادرشده و ارسال‌شده',
        percent: hasAnyFinancials ? (totalSupervisorReadyStatements / maxPipeline) * 100 : 0,
        paidAmount: totalSupervisorReadyStatements,
        baseCredit: totalBaseCredit || maxPipeline,
        remainingAmount: Math.max(0, totalBaseCredit - totalSupervisorReadyStatements),
        color: '#C67D24',
      },
      {
        id: 'approved-work',
        label: 'کارکرد تأییدشده فنی',
        fullTitle: 'جمع کارکردهای تأییدشده فنی دفتر فنی',
        percent: hasAnyFinancials ? (totalApprovedWork / maxPipeline) * 100 : 0,
        paidAmount: totalApprovedWork,
        baseCredit: totalBaseCredit || maxPipeline,
        remainingAmount: remainingCredit,
        color: '#2E7D32',
      },
    ];

    return {
      globalLedger,
      totalBaseCredit,
      totalPaid,
      utilizationPct,
      remainingCredit,
      hasCredit: totalBaseCredit > 0,
      hasAnyFinancials,
      topProjects: projectItems.slice(0, 5),
      stageItems,
    };
  }, [projects, budgets, progressStatements, payments, ledgersByProject, financialEvents]);

  // Active display bucket for Donut center readout
  const focusedBucket = useMemo(() => {
    const key = hoveredBucketKey ?? selectedBucket;
    if (!key) return null;
    return statusData.buckets.find((b) => b.key === key) ?? null;
  }, [hoveredBucketKey, selectedBucket, statusData.buckets]);

  // ── D3 Chart 1: Interactive Status Distribution Donut ───────────────────────
  // 1a. Build/rebuild donut geometry only when project status counts change
  useEffect(() => {
    const svgEl = donutSvgRef.current;
    if (!svgEl) return;

    const size = 204;
    const radius = size / 2;
    const outerRadius = radius - 12;
    const innerRadius = outerRadius - 26;
    const duration = prefersReducedMotion() ? 0 : 460;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const root = svg
      .append('g')
      .attr('class', 'donut-root')
      .attr('transform', `translate(${radius}, ${radius})`);

    // Subtle baseline ring
    const trackArc = d3
      .arc<unknown>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .startAngle(0)
      .endAngle(Math.PI * 2);

    root
      .append('path')
      .attr('d', trackArc({}) ?? '')
      .attr('fill', '#ECE8DF');

    const nonZero = statusData.buckets.filter((b) => b.count > 0);
    if (nonZero.length === 0) return;

    const pie = d3
      .pie<StatusBucketItem>()
      .value((d) => d.count)
      .sort(null)
      .padAngle(nonZero.length > 1 ? 0.032 : 0);

    const arcGen = d3
      .arc<d3.PieArcDatum<StatusBucketItem>>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .cornerRadius(4);

    const arcs = pie(nonZero);

    const paths = root
      .selectAll<SVGPathElement, d3.PieArcDatum<StatusBucketItem>>('path.status-slice')
      .data(arcs, (d) => d.data.key)
      .join('path')
      .attr('class', 'status-slice')
      .attr('fill', (d) => d.data.color)
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => {
        setHoveredBucketKey(d.data.key);
      })
      .on('mouseleave', () => {
        setHoveredBucketKey(null);
      })
      .on('click', (_event, d) => {
        onSelectBucket(selectedBucket === d.data.key ? null : d.data.key);
      });

    if (duration === 0) {
      paths.attr('d', (d) => arcGen(d) ?? '');
    } else {
      paths
        .transition()
        .duration(duration)
        .ease(d3.easeCubicOut)
        .attrTween('d', function (d) {
          const interpolate = d3.interpolate(
            { startAngle: d.startAngle, endAngle: d.startAngle },
            d
          );
          return (t) => arcGen(interpolate(t)) ?? '';
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusData.buckets]);

  const prevBucketsRef = useRef(statusData.buckets);

  // 1b. Smoothly highlight hovered/selected donut slice without replaying entrance sweep
  useEffect(() => {
    const svgEl = donutSvgRef.current;
    if (!svgEl) return;

    const slices = d3
      .select(svgEl)
      .selectAll<SVGPathElement, d3.PieArcDatum<StatusBucketItem>>('path.status-slice');

    slices.on('click', (_event, d) => {
      onSelectBucket(selectedBucket === d.data.key ? null : d.data.key);
    });

    if (prevBucketsRef.current !== statusData.buckets) {
      prevBucketsRef.current = statusData.buckets;
      return;
    }

    const size = 204;
    const radius = size / 2;
    const outerRadius = radius - 12;
    const innerRadius = outerRadius - 26;
    const duration = prefersReducedMotion() ? 0 : 160;

    const arcGen = d3
      .arc<d3.PieArcDatum<StatusBucketItem>>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .cornerRadius(4);

    const arcActiveGen = d3
      .arc<d3.PieArcDatum<StatusBucketItem>>()
      .innerRadius(innerRadius - 2)
      .outerRadius(outerRadius + 6)
      .cornerRadius(5);

    const activeKey = hoveredBucketKey ?? selectedBucket;

    slices
      .transition()
      .duration(duration)
      .ease(d3.easeCubicOut)
      .attr('fill', (d) =>
        hoveredBucketKey === d.data.key || selectedBucket === d.data.key
          ? d.data.hoverColor
          : d.data.color
      )
      .attr('opacity', (d) => {
        if (!activeKey) return 1;
        return activeKey === d.data.key ? 1 : 0.4;
      })
      .attr('d', (d) => {
        const isExpanded = hoveredBucketKey === d.data.key || selectedBucket === d.data.key;
        return (isExpanded ? arcActiveGen(d) : arcGen(d)) ?? '';
      });
  }, [hoveredBucketKey, selectedBucket, statusData.buckets, onSelectBucket]);

  // ── D3 Chart 2: Budget Utilization Semi-Circular Gauge ──────────────────────
  useEffect(() => {
    const svgEl = gaugeSvgRef.current;
    if (!svgEl) return;

    const width = 236;
    const height = 138;
    const cx = width / 2;
    const cy = 114;
    const outerRadius = 92;
    const innerRadius = 68;
    const startAngle = -Math.PI / 2;
    const endAngle = Math.PI / 2;
    const clampedRatio = Math.max(0, Math.min(1, budgetMetrics.utilizationPct / 100));
    const targetAngle = startAngle + Math.PI * clampedRatio;
    const fillColor = getUtilizationColor(budgetMetrics.utilizationPct, budgetMetrics.hasCredit);
    const duration = prefersReducedMotion() ? 0 : 580;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${cx}, ${cy})`);

    // Background gauge track
    const bgArc = d3
      .arc<unknown>()
      .innerRadius(innerRadius)
      .outerRadius(outerRadius)
      .startAngle(startAngle)
      .endAngle(endAngle)
      .cornerRadius(6);

    g.append('path')
      .attr('d', bgArc({}) ?? '')
      .attr('fill', '#ECE8DF');

    // Subtle quartile ticks (0%, 25%, 50%, 75%, 100%)
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    ticks.forEach((ratio) => {
      const angle = startAngle + Math.PI * ratio;
      // Convert D3 arc angle (0 = top/12 o'clock) to cartesian
      const sinA = Math.sin(angle);
      const cosA = -Math.cos(angle);
      const r1 = outerRadius + 3;
      const r2 = outerRadius + 8;
      g.append('line')
        .attr('x1', sinA * r1)
        .attr('y1', cosA * r1)
        .attr('x2', sinA * r2)
        .attr('y2', cosA * r2)
        .attr('stroke', '#C8C2B5')
        .attr('stroke-width', 1.25)
        .attr('stroke-linecap', 'round');
    });

    // End-cap percentage reference labels (0% on left, 100% on right for natural gauge sweep)
    g.append('text')
      .attr('x', -outerRadius + 4)
      .attr('y', 18)
      .attr('text-anchor', 'middle')
      .attr('fill', '#788290')
      .attr('font-size', '10px')
      .text('۰٪');

    g.append('text')
      .attr('x', outerRadius - 6)
      .attr('y', 18)
      .attr('text-anchor', 'middle')
      .attr('fill', '#788290')
      .attr('font-size', '10px')
      .text('۱۰۰٪');

    // Animated foreground utilization arc
    if (clampedRatio > 0) {
      const fgArc = d3
        .arc<number>()
        .innerRadius(innerRadius)
        .outerRadius(outerRadius)
        .startAngle(startAngle)
        .endAngle((a) => a)
        .cornerRadius(6);

      const fgPath = g.append('path').attr('fill', fillColor);

      if (duration === 0) {
        fgPath.attr('d', fgArc(targetAngle) ?? '');
      } else {
        fgPath
          .transition()
          .duration(duration)
          .ease(d3.easeCubicOut)
          .attrTween('d', () => {
            const interp = d3.interpolateNumber(startAngle, targetAngle);
            return (t) => fgArc(interp(t)) ?? '';
          });
      }
    }
  }, [budgetMetrics.utilizationPct, budgetMetrics.hasCredit]);

  // ── D3 Chart 3: Horizontal Budget Utilization Bar Chart ─────────────────────
  const activeBarItems =
    barMode === 'projects' ? budgetMetrics.topProjects : budgetMetrics.stageItems;

  useEffect(() => {
    const svgEl = barsSvgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (activeBarItems.length === 0) return;

    const rowHeight = 36;
    const width = Math.max(250, barsWidth);
    const rightMargin = width < 330 ? 96 : 120;
    const margin = { top: 6, right: rightMargin, bottom: 8, left: 46 };
    const height = activeBarItems.length * rowHeight + margin.top + margin.bottom;
    const innerWidth = Math.max(80, width - margin.left - margin.right);
    const innerHeight = height - margin.top - margin.bottom;
    const duration = prefersReducedMotion() ? 0 : 420;
    const maxLabelChars = width < 330 ? 14 : 18;

    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('height', height);

    const g = svg.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);

    const yScale = d3
      .scaleBand<string>()
      .domain(activeBarItems.map((d) => d.id))
      .range([0, innerHeight])
      .padding(0.32);

    const maxDomain = Math.max(100, ...activeBarItems.map((d) => Math.min(130, d.percent)));
    const xScale = d3.scaleLinear().domain([0, maxDomain]).range([0, innerWidth]);

    // Subtle 50% and 100% reference gridlines
    [50, 100].forEach((mark) => {
      if (mark > maxDomain) return;
      const xPos = innerWidth - xScale(mark);
      g.append('line')
        .attr('x1', xPos)
        .attr('x2', xPos)
        .attr('y1', 0)
        .attr('y2', innerHeight)
        .attr('stroke', mark === 100 ? '#DDD7CA' : '#EFECE4')
        .attr('stroke-dasharray', mark === 100 ? '3,3' : '2,3')
        .attr('stroke-width', 1);
    });

    const rows = g
      .selectAll<SVGGElement, UtilizationBarItem>('g.bar-row')
      .data(activeBarItems, (d) => d.id)
      .join('g')
      .attr('class', 'bar-row')
      .attr('transform', (d) => `translate(0, ${yScale(d.id) ?? 0})`)
      .style('cursor', (d) => (d.project ? 'pointer' : 'default'));

    const bandH = yScale.bandwidth();

    // Background track
    rows
      .append('rect')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', innerWidth)
      .attr('height', bandH)
      .attr('rx', 5)
      .attr('fill', '#F1EFE9');

    // RTL-aligned bar growing right-to-left
    const bars = rows
      .append('rect')
      .attr('y', 0)
      .attr('height', bandH)
      .attr('rx', 5)
      .attr('fill', (d) => d.color)
      .attr('x', innerWidth)
      .attr('width', 0);

    bars
      .transition()
      .duration(duration)
      .ease(d3.easeCubicOut)
      .attr('x', (d) => {
        const w = Math.max(0, xScale(Math.min(maxDomain, Math.max(0, d.percent))));
        return innerWidth - w;
      })
      .attr('width', (d) => Math.max(0, xScale(Math.min(maxDomain, Math.max(0, d.percent)))));

    // Right-side category/project label anchored to right edge of chart (RTL flows leftward into rightMargin)
    rows
      .append('text')
      .attr('x', innerWidth + margin.right - 2)
      .attr('y', bandH / 2 + 4)
      .attr('text-anchor', 'start')
      .attr('direction', 'rtl')
      .attr('fill', '#243B5A')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text((d) =>
        d.label.length > maxLabelChars ? `${d.label.slice(0, maxLabelChars - 1)}…` : d.label
      );

    // Left-side percentage readout anchored cleanly inside left margin
    rows
      .append('text')
      .attr('x', -8)
      .attr('y', bandH / 2 + 4)
      .attr('text-anchor', 'end')
      .attr('direction', 'ltr')
      .attr('fill', (d) => (d.percent > 100 ? '#B83838' : '#354F73'))
      .attr('font-size', '11px')
      .attr('font-weight', '700')
      .text((d) => formatPercentPersian(d.percent));

    // Invisible full-row interactive hit target
    rows
      .append('rect')
      .attr('x', -margin.left)
      .attr('y', -4)
      .attr('width', width)
      .attr('height', bandH + 8)
      .attr('fill', 'transparent')
      .on('mouseenter', function (event: MouseEvent, d) {
        d3.select(this.parentNode as SVGGElement)
          .select('rect:first-of-type')
          .attr('fill', '#E6E2D8');
        const containerRect = barsContainerRef.current?.getBoundingClientRect();
        if (containerRect) {
          setHoveredBar({
            item: d,
            x: event.clientX - containerRect.left,
            y: event.clientY - containerRect.top,
          });
        }
      })
      .on('mousemove', function (event: MouseEvent, d) {
        const containerRect = barsContainerRef.current?.getBoundingClientRect();
        if (containerRect) {
          setHoveredBar({
            item: d,
            x: event.clientX - containerRect.left,
            y: event.clientY - containerRect.top,
          });
        }
      })
      .on('mouseleave', function () {
        d3.select(this.parentNode as SVGGElement)
          .select('rect:first-of-type')
          .attr('fill', '#F1EFE9');
        setHoveredBar(null);
      })
      .on('click', (_event, d) => {
        if (d.project) {
          onOpenProject(d.project);
        }
      });
  }, [activeBarItems, barsWidth, onOpenProject]);

  const gaugeStatusLabel = useMemo(() => {
    if (!budgetMetrics.hasCredit) return 'اعتباری ثبت نشده است';
    if (budgetMetrics.utilizationPct > 100) return 'هشدار تجاوز از اعتبار مبنا';
    if (budgetMetrics.utilizationPct >= 85) return 'نزدیک به سقف اعتبار';
    if (budgetMetrics.utilizationPct >= 40) return 'روند جذب مطلوب';
    if (budgetMetrics.utilizationPct > 0) return 'در ابتدای جذب اعتبار';
    return 'بدون کارکرد تأییدشده';
  }, [budgetMetrics.hasCredit, budgetMetrics.utilizationPct]);

  return (
    <section
      aria-label="تحلیل نموداری وضعیت پروژه‌ها و جذب اعتبارات"
      className="rounded-[var(--app-radius)] border border-[#E5E0D5] bg-[#FFFFFF] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-3">
        <div className="flex items-center gap-2">
          <PieChart className="h-4.5 w-4.5 text-[#243B5A]" />
          <div>
            <h2 className="text-sm font-bold text-[#1D3250] sm:text-base">
              نمای تحلیلی وضعیت پروژه‌ها و جذب اعتبارات
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedBucket && (
            <button
              type="button"
              onClick={() => onSelectBucket(null)}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D7D2C6] bg-[#FAF8F3] px-3 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] hover:bg-[#E5EBF2] cursor-pointer"
            >
              نمایش همه دسته‌ها
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('budget')}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#243B5A] hover:bg-[#EEF3F9] cursor-pointer"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>جزئیات بودجه</span>
            <ArrowUpLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Hairline-Divided Two-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-0 lg:divide-x lg:divide-x-reverse lg:divide-[#ECE8DF]">
        {/* Panel 1: Project Distribution by Status (Active / Stopped / Completed) */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-5 lg:pl-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-[#2E7D32]" />
              <h3 className="text-xs font-bold text-[#1D3250] sm:text-sm">
                توزیع پروژه‌ها بر اساس وضعیت
              </h3>
            </div>
            <span className="text-[11px] font-medium tabular-nums text-[#5B6573]">
              مجموع: {toPersianDigits(statusData.total)} پروژه
            </span>
          </div>

          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
            {/* D3 Donut Container */}
            <div className="relative h-[204px] w-[204px] shrink-0">
              <svg
                ref={donutSvgRef}
                viewBox="0 0 204 204"
                className="h-full w-full overflow-visible"
                role="img"
                aria-label={`نمودار توزیع وضعیت پروژه‌ها: ${statusData.buckets
                  .map((b) => `${b.label} ${b.count}`)
                  .join('، ')}`}
              />
              {/* Center Dynamic Readout */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                {focusedBucket ? (
                  <>
                    <span
                      className="text-2xl font-bold leading-none tabular-nums"
                      style={{ color: focusedBucket.color }}
                    >
                      {formatPercentPersian(focusedBucket.percent)}
                    </span>
                    <span className="mt-1 text-xs font-bold text-[#1D3250]">
                      {focusedBucket.label}
                    </span>
                    <span className="mt-0.5 text-[11px] tabular-nums text-[#5B6573]">
                      {toPersianDigits(focusedBucket.count)} پروژه
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-2xl font-bold leading-none tabular-nums text-[#1D3250]">
                      {toPersianDigits(statusData.total)}
                    </span>
                    <span className="mt-1 text-xs font-medium text-[#5B6573]">
                      {statusData.total === 0 ? 'پرونده ثبت‌شده' : 'کل پروژه‌ها'}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Interactive Status Breakdown List (Zero-pill, single-elevation rows) */}
            <div className="w-full min-w-0 flex-1 space-y-1.5">
              {statusData.buckets.map((bucket) => {
                const isSelected = selectedBucket === bucket.key;
                const isHovered = hoveredBucketKey === bucket.key;
                return (
                  <button
                    key={bucket.key}
                    type="button"
                    disabled={statusData.total === 0}
                    onMouseEnter={() => statusData.total > 0 && setHoveredBucketKey(bucket.key)}
                    onMouseLeave={() => setHoveredBucketKey(null)}
                    onFocus={() => statusData.total > 0 && setHoveredBucketKey(bucket.key)}
                    onBlur={() => setHoveredBucketKey(null)}
                    onClick={() => onSelectBucket(isSelected ? null : bucket.key)}
                    className={`w-full rounded-[var(--app-radius-inner)] px-3 py-2 text-right transition-colors ${
                      statusData.total === 0
                        ? 'cursor-default bg-[#FAF8F3]'
                        : isSelected
                          ? 'cursor-pointer bg-[#EBF1F8] ring-1 ring-[#243B5A]/30'
                          : isHovered
                            ? 'cursor-pointer bg-[#F5F7FA]'
                            : 'cursor-pointer bg-[#FAF8F3]/70 hover:bg-[#F5F7FA]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: bucket.color }}
                        />
                        <span className="truncate text-xs font-bold text-[#1D3250]">
                          {bucket.label}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                        <span className="text-xs font-bold text-[#1D3250]">
                          {toPersianDigits(bucket.count)}
                        </span>
                        <span className="w-10 text-left text-[11px] font-semibold text-[#5B6573]">
                          {formatPercentPersian(bucket.percent)}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 truncate pr-4 text-[10.5px] text-[#6B7482]">
                      {bucket.detail}
                    </p>
                  </button>
                );
              })}

              {statusData.total === 0 && (
                <div className="pt-1.5 text-center sm:text-right">
                  <button
                    type="button"
                    onClick={() => onNavigate('projects')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#243B5A] bg-[#243B5A] px-3 py-1.5 text-xs font-medium text-[#FAF8F3] hover:bg-[#354F73] cursor-pointer"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    <span>ثبت اولین پروژه</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Panel 2: Budget Utilization Percentage (Gauge + D3 Horizontal Bar Chart) */}
        <div className="flex flex-col justify-between gap-4 border-t border-[#ECE8DF] pt-4 lg:col-span-7 lg:border-t-0 lg:pr-6 lg:pt-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Wallet className="h-4 w-4 text-[#243B5A]" />
              <h3 className="text-xs font-bold text-[#1D3250] sm:text-sm">
                درصد جذب و مصرف بودجه
              </h3>
            </div>

            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="حالت نمایش نمودار بودجه"
              className="inline-flex rounded-lg border border-[#E2DDD2] bg-[#FAF8F3] p-0.5 text-[11px]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={barMode === 'projects'}
                onClick={() => setBarMode('projects')}
                className={`min-h-[30px] rounded-md px-2.5 font-semibold transition-colors cursor-pointer ${
                  barMode === 'projects'
                    ? 'bg-[#243B5A] text-[#FAF8F3]'
                    : 'text-[#4E5B6B] hover:text-[#1D3250]'
                }`}
              >
                به‌تفکیک پروژه
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={barMode === 'stages'}
                onClick={() => setBarMode('stages')}
                className={`min-h-[30px] rounded-md px-2.5 font-semibold transition-colors cursor-pointer ${
                  barMode === 'stages'
                    ? 'bg-[#243B5A] text-[#FAF8F3]'
                    : 'text-[#4E5B6B] hover:text-[#1D3250]'
                }`}
              >
                مراحل اعتبار
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center">
            {/* D3 Semi-Circular Utilization Gauge */}
            <div className="flex flex-col items-center md:col-span-5">
              <div className="relative h-[138px] w-[236px]">
                <svg
                  ref={gaugeSvgRef}
                  viewBox="0 0 236 138"
                  className="h-full w-full overflow-visible"
                  role="img"
                  aria-label={`درصد جذب بودجه کل: ${formatPercentPersian(budgetMetrics.utilizationPct)}`}
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-4 flex flex-col items-center text-center">
                  <span
                    className="text-2xl font-bold leading-none tabular-nums"
                    style={{
                      color: getUtilizationColor(
                        budgetMetrics.utilizationPct,
                        budgetMetrics.hasCredit
                      ),
                    }}
                  >
                    {formatPercentPersian(budgetMetrics.utilizationPct)}
                  </span>
                  <span className="mt-1 text-[11px] font-medium text-[#5B6573]">
                    {gaugeStatusLabel}
                  </span>
                </div>
              </div>

              {/* Clean Tinted Financial Totals Strip (Unboxed, zero nested borders) */}
              <div className="mt-2 grid w-full grid-cols-2 gap-2 rounded-[var(--app-radius-inner)] bg-[#F6F8FB] px-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <div className="text-[#5B6573]">کارکرد تأییدشده فنی</div>
                  <div
                    className="mt-0.5 truncate font-bold tabular-nums text-[#24663B]"
                    title={`${formatAmount(budgetMetrics.totalPaid)} ریال`}
                  >
                    {formatCompactRial(budgetMetrics.totalPaid)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[#5B6573]">اعتبار مبنا</div>
                  <div
                    className="mt-0.5 truncate font-bold tabular-nums text-[#1D3250]"
                    title={`${formatAmount(budgetMetrics.totalBaseCredit)} ریال`}
                  >
                    {formatCompactRial(budgetMetrics.totalBaseCredit)}
                  </div>
                </div>
              </div>
            </div>

            {/* D3 Horizontal Bar Chart */}
            <div ref={barsContainerRef} className="relative min-w-0 md:col-span-7">
              {barMode === 'projects' && budgetMetrics.topProjects.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-[var(--app-radius-inner)] bg-[#FAF8F3] px-4 py-7 text-center">
                  <p className="text-xs font-semibold text-[#243B5A]">
                    اطلاعات بودجه پروژه‌ای برای نمایش ثبت نشده است
                  </p>
                  <p className="text-[11px] text-[#788290]">
                    پس از ثبت پروژه و درج اعتبار یا کارکرد تأییدشده فنی، درصد جذب هر پروژه در اینجا ترسیم می‌شود.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('budget')}
                    className="mt-1 inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#CEC8BA] bg-[#FFFFFF] px-3 text-xs font-medium text-[#243B5A] hover:border-[#243B5A] cursor-pointer"
                  >
                    <span>ورود به بخش بودجه</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="mb-1 flex items-center justify-between text-[10.5px] text-[#6B7482]">
                    <span>
                      {barMode === 'projects'
                        ? 'پنج پروژه با بیشترین اعتبار (برای مشاهده پرونده کلیک کنید)'
                        : 'مقایسه مراحل زنجیره اعتبار نسبت به سقف مصوب'}
                    </span>
                    {!budgetMetrics.hasAnyFinancials && (
                      <span className="font-medium text-[#8C611D]">بدون رقم مالی</span>
                    )}
                  </div>
                  <svg
                    ref={barsSvgRef}
                    className="w-full overflow-visible"
                    role="img"
                    aria-label="نمودار میله‌ای درصد جذب بودجه"
                  />
                </>
              )}

              {/* Clamped Floating Hover Tooltip */}
              {hoveredBar && (
                <div
                  className="pointer-events-none absolute z-20 w-56 rounded-lg border border-[#243B5A]/20 bg-[#1D3250] px-3 py-2 text-[11px] text-[#FAF8F3] shadow-lg"
                  style={{
                    left: Math.max(8, Math.min(barsWidth - 232, hoveredBar.x - 112)),
                    top: Math.max(4, hoveredBar.y - 86),
                  }}
                >
                  <div className="truncate font-bold text-[#FFFFFF]">
                    {hoveredBar.item.fullTitle}
                  </div>
                  <div className="mt-1.5 space-y-0.5 tabular-nums text-[#DCE6F5]">
                    <div className="flex items-center justify-between gap-2">
                      <span>درصد جذب:</span>
                      <span className="font-bold text-[#FFFFFF]">
                        {formatPercentPersian(hoveredBar.item.percent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>{barMode === 'projects' ? 'کارکرد تأییدشده فنی:' : 'مبلغ مرحله:'}</span>
                      <span>{formatAmount(hoveredBar.item.paidAmount)} ریال</span>
                    </div>
                    {barMode === 'projects' && (
                      <div className="flex items-center justify-between gap-2">
                        <span>اعتبار مبنا:</span>
                        <span>{formatAmount(hoveredBar.item.baseCredit)} ریال</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
