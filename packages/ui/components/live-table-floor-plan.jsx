import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertCircleIcon,
  CheckmarkBadge01Icon,
  Clock01Icon,
  Restaurant01Icon,
  Tick02Icon,
  Cancel01Icon,
  Layers01Icon,
  GridIcon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
  RefreshIcon,
  UserGroupIcon,
  Calendar01Icon,
  Call02Icon,
  PlusSignIcon,
  InformationCircleIcon,
  ArrowRight01Icon,
  DashboardSquare02Icon,
  Location01Icon
} from 'hugeicons-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button
} from '@smo/ui';

/** A table's name: "Terrace 4" when it has an area, else "Table 4" (same rule as the operations app) */
const tableName = (t) => (t?.area ? `${t.area} ${t.tableNumber}` : `Table ${t?.tableNumber ?? ''}`);

// Status configurations
export const TABLE_STATUS_CONFIG = {
  AVAILABLE: {
    label: 'Available',
    color: '#10B981',
    bgColor: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    svgGrad: 'grad-available',
    description: 'Clean & ready for walk-ins or bookings'
  },
  OCCUPIED: {
    label: 'Occupied',
    color: '#3B82F6',
    bgColor: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30',
    dotColor: 'bg-blue-500',
    svgGrad: 'grad-occupied',
    description: 'Guests seated & ordering'
  },
  PROCESSING: {
    label: 'Cooking',
    color: '#F59E0B',
    bgColor: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30',
    dotColor: 'bg-amber-500',
    svgGrad: 'grad-processing',
    description: 'Order in kitchen preparation'
  },
  READY: {
    label: 'Food Ready',
    color: '#8B5CF6',
    bgColor: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30',
    dotColor: 'bg-purple-500',
    svgGrad: 'grad-ready',
    description: 'Plates hot & ready on pass'
  },
  SERVED: {
    label: 'Served',
    color: '#06B6D4',
    bgColor: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30',
    dotColor: 'bg-cyan-500',
    svgGrad: 'grad-served',
    description: 'Dining course in progress'
  },
  BILL_REQUESTED: {
    label: 'Bill Requested',
    color: '#EAB308',
    bgColor: 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/30',
    dotColor: 'bg-yellow-500',
    svgGrad: 'grad-bill',
    description: 'Bill called / payment pending'
  },
  RESERVED: {
    label: 'Reserved',
    color: '#EC4899',
    bgColor: 'bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-500/30',
    dotColor: 'bg-pink-500',
    svgGrad: 'grad-reserved',
    description: 'Pre-booked reservation window'
  },
  ATTENTION: {
    label: 'Waiter Called',
    color: '#EF4444',
    bgColor: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30 animate-pulse',
    dotColor: 'bg-red-500',
    svgGrad: 'grad-attention',
    description: 'Customer requests staff assistance'
  }
};

/**
 * Flat chair marker: a small rounded pill, tinted with the table's status colour when seated.
 * rotation=0 places it above the table (long side facing the table).
 */
const RealisticChair = ({ x, y, rotation = 0, isOccupied = false, accentColor = '#3b82f6' }) => (
  <g transform={`translate(${x}, ${y}) rotate(${rotation})`}>
    <rect
      x="-8"
      y="-4"
      width="16"
      height="8"
      rx="4"
      className={isOccupied ? undefined : 'fill-zinc-200 dark:fill-zinc-800'}
      fill={isOccupied ? accentColor : undefined}
      fillOpacity={isOccupied ? 0.45 : undefined}
    />
  </g>
);

/**
 * Computes exact chair positions around a table according to its seating capacity N.
 * Guarantees exactly N chairs are generated for every table.
 */
function generateChairsForTable(capacity, shape, width, height, isOccupied, statusColor) {
  const chairs = [];
  const N = Math.max(1, parseInt(capacity, 10) || 4);

  // Round Table: for capacity <= 5 or when shape is round
  if (shape === 'round' || (!shape.includes('rectangle') && N <= 5)) {
    const R = N <= 2 ? 30 : N === 3 ? 34 : N === 4 ? 38 : 42;
    const chairDistance = R + 11;
    for (let i = 0; i < N; i++) {
      // Angle in degrees starting at 12 o'clock (0 deg)
      const deg = (i * 360) / N;
      const rad = (deg * Math.PI) / 180;
      const x = chairDistance * Math.sin(rad);
      const y = -chairDistance * Math.cos(rad);
      chairs.push({
        id: `chair-${i}`,
        x,
        y,
        rotation: deg,
        isOccupied,
        statusColor
      });
    }
  } else {
    // Rectangular / Square Table: for capacity >= 6, or square tables
    const W = width || (N <= 4 ? 56 : Math.max(86, Math.ceil(N / 2) * 26 + 10));
    const H = height || (N <= 4 ? 56 : 54);

    if (N === 4 && W === H) {
      // 4-person Square Table: 1 chair on each side
      chairs.push({ id: 'chair-0', x: 0, y: -H / 2 - 11, rotation: 0, isOccupied, statusColor });
      chairs.push({ id: 'chair-1', x: W / 2 + 11, y: 0, rotation: 90, isOccupied, statusColor });
      chairs.push({ id: 'chair-2', x: 0, y: H / 2 + 11, rotation: 180, isOccupied, statusColor });
      chairs.push({ id: 'chair-3', x: -W / 2 - 11, y: 0, rotation: 270, isOccupied, statusColor });
    } else {
      // Rectangular Table (e.g. 6, 7, 8, 10, 12 covers)
      const hasLeftHead = N >= 7;
      const hasRightHead = N >= 8;
      const headChairsCount = (hasLeftHead ? 1 : 0) + (hasRightHead ? 1 : 0);
      const sideChairsTotal = N - headChairsCount;
      const topCount = Math.ceil(sideChairsTotal / 2);
      const bottomCount = Math.floor(sideChairsTotal / 2);

      // Top Side Chairs
      for (let i = 0; i < topCount; i++) {
        const x = -W / 2 + ((i + 0.5) * W) / topCount;
        chairs.push({
          id: `chair-top-${i}`,
          x,
          y: -H / 2 - 11,
          rotation: 0,
          isOccupied,
          statusColor
        });
      }

      // Bottom Side Chairs
      for (let i = 0; i < bottomCount; i++) {
        const x = -W / 2 + ((i + 0.5) * W) / bottomCount;
        chairs.push({
          id: `chair-bottom-${i}`,
          x,
          y: H / 2 + 11,
          rotation: 180,
          isOccupied,
          statusColor
        });
      }

      // Left Head Chair
      if (hasLeftHead) {
        chairs.push({
          id: 'chair-left',
          x: -W / 2 - 11,
          y: 0,
          rotation: 270,
          isOccupied,
          statusColor
        });
      }

      // Right Head Chair
      if (hasRightHead) {
        chairs.push({
          id: 'chair-right',
          x: W / 2 + 11,
          y: 0,
          rotation: 90,
          isOccupied,
          statusColor
        });
      }
    }
  }

  return chairs;
}

/**
 * Computes geometric positions for restaurant tables evenly across the canvas
 */
function computeFloorLayout(tables = []) {
  if (!tables || tables.length === 0) return [];

  const n = tables.length;
  const cols = n <= 4 ? Math.max(n, 2) : n <= 8 ? 4 : n <= 15 ? 5 : 6;
  const colWidth = 1000 / cols;
  const rowHeight = 150;
  const startX = 60 + colWidth / 2;
  const startY = 90;

  return tables.map((tbl, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = startX + col * colWidth;
    const y = startY + row * rowHeight;
    const capacity = parseInt(tbl.capacity, 10) || 4;
    const shape = tbl.shape || (capacity <= 5 ? 'round' : 'rectangle');

    // Determine tabletop width & height
    let w = 56;
    let h = 54;
    if (shape === 'round') {
      const r = capacity <= 2 ? 30 : capacity === 3 ? 34 : capacity === 4 ? 38 : 42;
      w = r * 2;
      h = r * 2;
    } else {
      w = capacity <= 4 ? 56 : Math.max(86, Math.ceil(capacity / 2) * 26 + 10);
      h = 54;
    }

    return {
      ...tbl,
      x,
      y,
      width: w,
      height: h,
      shape,
      capacity
    };
  });
}

/**
 * Custom Realistic SVG Table Element with Exact Chairs & Surface Information
 */
const SvgTableElement = ({ table, isSelected, onSelect }) => {
  const cfg = TABLE_STATUS_CONFIG[table.status] || TABLE_STATUS_CONFIG.AVAILABLE;
  const isAttention = table.status === 'ATTENTION' || table.hasWaiterCall;
  const isReady = table.status === 'READY';
  const isBill = table.status === 'BILL_REQUESTED';
  const isReserved = table.status === 'RESERVED';
  const isOccupied = ['OCCUPIED', 'PROCESSING', 'READY', 'SERVED', 'BILL_REQUESTED', 'ATTENTION'].includes(table.status);

  const capacity = table.capacity || 4;
  const isRound = table.shape === 'round';
  const R = capacity <= 2 ? 30 : capacity === 3 ? 34 : capacity === 4 ? 38 : 42;
  const W = table.width || (capacity <= 4 ? 56 : Math.max(86, Math.ceil(capacity / 2) * 26 + 10));
  const H = table.height || (capacity <= 4 ? 56 : 54);

  // Generate exact chairs matching capacity
  const chairs = useMemo(() => {
    return generateChairsForTable(capacity, table.shape, W, H, isOccupied, cfg.color);
  }, [capacity, table.shape, W, H, isOccupied, cfg.color]);

  return (
    <g
      id={`table-node-${table.tableNumber}`}
      transform={`translate(${table.x}, ${table.y})`}
      className="cursor-pointer select-none"
      onClick={() => onSelect(table)}
    >
      <title>{`${tableName(table)} · ${cfg.label} (${capacity} seats)`}</title>

      {/* Pulsing Alert Radar for WAITER CALL */}
      {isAttention && (
        <>
          <circle cx="0" cy="0" r={isRound ? R + 4 : W / 2 + 4} stroke="#EF4444" strokeWidth="2.5" fill="none" opacity="0.8">
            <animate attributeName="r" values={`${isRound ? R : W / 2};${isRound ? R + 26 : W / 2 + 30};${isRound ? R + 44 : W / 2 + 50}`} dur="1.8s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.85;0.35;0" dur="1.8s" repeatCount="indefinite" />
          </circle>
        </>
      )}

      {/* Luminous Pulsing Halo for BILL REQUESTED */}
      {isBill && (
        <circle cx="0" cy="0" r={isRound ? R + 4 : W / 2 + 4} stroke="#EAB308" strokeWidth="2" fill="none" opacity="0.8">
          <animate attributeName="r" values={`${isRound ? R : W / 2};${isRound ? R + 18 : W / 2 + 20}`} dur="1.6s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.8;0" dur="1.6s" repeatCount="indefinite" />
        </circle>
      )}

      {/* Selection ring */}
      {isSelected && (
        <circle
          cx="0"
          cy="0"
          r={isRound ? R + 17 : Math.max(W, H) / 2 + 17}
          stroke={cfg.color}
          strokeWidth="1.5"
          strokeDasharray="4 3"
          fill="none"
        />
      )}

      {/* Chairs (exactly one per seat) */}
      <g>
        {chairs.map((chair) => (
          <RealisticChair
            key={chair.id}
            x={chair.x}
            y={chair.y}
            rotation={chair.rotation}
            isOccupied={chair.isOccupied}
            accentColor={cfg.color}
          />
        ))}
      </g>

      {/* Table top: flat surface with a status-coloured outline */}
      {isRound ? (
        <circle
          cx="0"
          cy="0"
          r={R}
          className="fill-white dark:fill-zinc-900"
          stroke={cfg.color}
          strokeWidth={isSelected ? 2.5 : 1.5}
        />
      ) : (
        <rect
          x={-W / 2}
          y={-H / 2}
          width={W}
          height={H}
          rx="8"
          className="fill-white dark:fill-zinc-900"
          stroke={cfg.color}
          strokeWidth={isSelected ? 2.5 : 1.5}
        />
      )}

      {/* Table text */}
      <g className="pointer-events-none">
        <text
          x="0"
          y="-9"
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-zinc-900 dark:fill-zinc-100"
          fontSize="13"
          fontWeight="700"
        >
          T{table.tableNumber}
        </text>
        <text
          x="0"
          y="4"
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-zinc-400 dark:fill-zinc-500"
          fontSize="8"
          fontWeight="500"
        >
          {capacity} seats
        </text>
        <text
          x="0"
          y="16"
          textAnchor="middle"
          dominantBaseline="central"
          fill={isReserved && table.activeReservation ? TABLE_STATUS_CONFIG.RESERVED.color : table.nextReservation && !table.currentOrder ? '#a1a1aa' : cfg.color}
          fontSize="8"
          fontWeight="600"
        >
          {isReserved && table.activeReservation
            ? `${new Date(table.activeReservation.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${table.activeReservation.guestName?.split(' ')[0] || 'Booked'}`
            : table.currentOrder
              ? `₹${Math.round(table.unpaidTotal ?? table.currentOrder.totalAmount).toLocaleString('en-IN')} · ${cfg.label}`
              : table.nextReservation
                ? `Next ${new Date(table.nextReservation.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : cfg.label}
        </text>
      </g>

      <g className="pointer-events-none">
        {/* Top-Right Status Badge Indicator */}        {/* Top-Right Status Badge Indicator */}
        {isAttention ? (
          <g transform={`translate(${isRound ? R - 6 : W / 2 - 4}, ${isRound ? -R + 6 : -H / 2 + 4})`}>
            <circle cx="0" cy="0" r="7.5" fill="#EF4444" className="stroke-white dark:stroke-zinc-950" strokeWidth="1.5" />
            <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="bold">!</text>
          </g>
        ) : isBill ? (
          <g transform={`translate(${isRound ? R - 6 : W / 2 - 4}, ${isRound ? -R + 6 : -H / 2 + 4})`}>
            <circle cx="0" cy="0" r="7.5" fill="#EAB308" className="stroke-white dark:stroke-zinc-950" strokeWidth="1.5" />
            <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">₹</text>
          </g>
        ) : isReady ? (
          <g transform={`translate(${isRound ? R - 6 : W / 2 - 4}, ${isRound ? -R + 6 : -H / 2 + 4})`}>
            <circle cx="0" cy="0" r="7.5" fill="#8B5CF6" className="stroke-white dark:stroke-zinc-950" strokeWidth="1.5" />
            <text x="0" y="2.5" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">✓</text>
          </g>
        ) : isReserved ? (
          <g transform={`translate(${isRound ? R - 6 : W / 2 - 4}, ${isRound ? -R + 6 : -H / 2 + 4})`}>
            <circle cx="0" cy="0" r="7.5" fill="#EC4899" className="stroke-white dark:stroke-zinc-950" strokeWidth="1.5" />
            <text x="0" y="2.5" textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="bold">R</text>
          </g>
        ) : null}
      </g>
    </g>
  );
};

const VIEW_META = {
  boxes: { id: 'boxes', label: 'Tables', icon: DashboardSquare02Icon },
  floor: { id: 'floor', label: 'Floor plan', icon: Layers01Icon },
  schedule: { id: 'schedule', label: 'Reservations', icon: Calendar01Icon },
  grid: { id: 'grid', label: 'Grid', icon: GridIcon },
};

/* ---------- Boxes view: one clean tile per table, grouped by area ---------- */

const BUSY = ['OCCUPIED', 'PROCESSING', 'READY', 'SERVED', 'BILL_REQUESTED', 'ATTENTION'];

function minutesSince(iso) {
  if (!iso) return null;
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

const formatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The short second line of a tile: what is happening at the table */
function tileDetail(tbl) {
  if (tbl.status === 'ATTENTION') return 'Needs a waiter';
  if (tbl.status === 'BILL_REQUESTED') return 'Wants the bill';
  if (tbl.isPaid && tbl.currentOrder && tbl.status === 'SERVED') return 'Paid · free when they leave';
  if (tbl.currentOrder) {
    // The table's whole running bill (all unpaid batches); the latest order only when that isn't known
    const total = Math.round(tbl.unpaidTotal ?? tbl.currentOrder.totalAmount ?? 0);
    const amount = total > 0 ? `₹${total.toLocaleString('en-IN')}` : tbl.isPaid ? 'Paid' : 'Seated';
    const since = minutesSince(tbl.currentOrder.createdAt);
    return since ? `${amount} · ${since}` : amount;
  }
  if (tbl.activeReservation) return `${tbl.activeReservation.guestName || 'Booked'} · ${formatTime(tbl.activeReservation.startsAt)}`;
  if (tbl.nextReservation) return `Booked ${formatTime(tbl.nextReservation.startsAt)}`;
  return `${tbl.capacity || 4} seats`;
}

const TableTile = ({ table, onSelect }) => {
  const cfg = TABLE_STATUS_CONFIG[table.status] || TABLE_STATUS_CONFIG.AVAILABLE;
  const free = table.status === 'AVAILABLE';
  const urgent = table.status === 'ATTENTION' || table.status === 'BILL_REQUESTED';
  // Readable text in light and dark mode: the status's own text classes
  const textCls = (cfg.bgColor || '').split(' ').filter(c => c.startsWith('text-') || c.startsWith('dark:text-')).join(' ');
  return (
    <button
      type="button"
      onClick={() => onSelect(table)}
      aria-label={`${tableName(table)}, ${cfg.label}`}
      className={`group relative flex aspect-square sm:aspect-[4/3] min-h-[96px] sm:min-h-[104px] flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 dark:focus-visible:ring-zinc-100 ${free
        ? 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
        : 'border-transparent'}`}
      style={free ? undefined : { backgroundColor: `${cfg.color}14`, borderColor: `${cfg.color}55` }}
    >
      {urgent && <span className="absolute right-2.5 top-2.5 size-2.5 rounded-full animate-ping" style={{ backgroundColor: cfg.color }} />}
      <span className="flex items-start justify-between gap-2">
        <span className="text-2xl sm:text-[28px] font-bold leading-none tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50">{table.tableNumber}</span>
        {!urgent && <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: cfg.color }} />}
      </span>
      <span className="min-w-0">
        <span className={`block truncate text-xs font-semibold ${free ? 'text-zinc-500 dark:text-zinc-400' : textCls}`}>{cfg.label}</span>
        <span className="block truncate text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">{tileDetail(table)}</span>
      </span>
    </button>
  );
};

const TableBoxes = ({ tables, areaFilter, onSelect }) => {
  // Areas in floor order (by their lowest table number); tables with no area last
  const groups = useMemo(() => {
    const byArea = new Map();
    [...tables].sort((a, b) => a.tableNumber - b.tableNumber).forEach(t => {
      const key = t.area || '';
      if (!byArea.has(key)) byArea.set(key, []);
      byArea.get(key).push(t);
    });
    const named = [...byArea.entries()].filter(([k]) => k);
    const loose = byArea.get('') || [];
    const out = named.map(([name, list]) => ({ name, list }));
    if (loose.length) out.push({ name: named.length ? 'Other tables' : '', list: loose });
    return areaFilter ? out.filter(g => g.name === areaFilter) : out;
  }, [tables, areaFilter]);

  if (!groups.length) {
    return <p className="py-16 text-center text-sm text-zinc-500">No tables match this filter.</p>;
  }
  return (
    <div className="space-y-6 p-4 sm:p-5">
      {groups.map(g => {
        const busy = g.list.filter(t => BUSY.includes(t.status)).length;
        return (
          <section key={g.name || 'all'} aria-label={g.name || 'Tables'}>
            {g.name && (
              <div className="mb-2.5 flex items-baseline gap-2">
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{g.name}</h4>
                <span className="text-xs text-zinc-500 tabular-nums">{busy} of {g.list.length} in use</span>
              </div>
            )}
            <div className="grid gap-2 sm:gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(96px,1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(118px,1fr))]">
              {g.list.map(t => <TableTile key={t.id || t.tableNumber} table={t} onSelect={onSelect} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
};

export const LiveTableFloorPlan = ({
  floorStatus,
  onSelectTable,
  onResolveWaiterCall,
  onOpenPOS,
  onSeatReservation,
  onBookTable,
  // Guests changed tables / left: (table) => void. Shown for tables with something on them.
  onMoveBill,
  onFreeTable,
  // Additional tabs rendered by the host page: [{ id, label, icon, render: () => node }]
  extraViews = [],
  // Which built-in views to offer, in order: 'boxes' | 'floor' | 'schedule' | 'grid'
  views = ['floor', 'schedule', 'grid'],
  className = ''
}) => {
  const [selectedTable, setSelectedTable] = useState(null);
  const [isResolvingCall, setIsResolvingCall] = useState(false);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [viewMode, setViewMode] = useState(views[0] || 'floor'); // 'boxes' | 'floor' | 'schedule' | 'grid'
  const [areaFilter, setAreaFilter] = useState('');
  const [zoomLevel, setZoomLevel] = useState(1);
  const containerRef = useRef(null);

  const tables = floorStatus?.tables || [];
  const layoutTables = useMemo(() => computeFloorLayout(tables), [tables]);

  // Keep selectedTable in sync with real-time updates from floorStatus
  useEffect(() => {
    if (selectedTable) {
      const freshTable = tables.find((t) => t.id === selectedTable.id);
      if (freshTable) {
        setSelectedTable((prev) => (prev ? { ...prev, ...freshTable } : null));
      }
    }
  }, [tables]);

  // Compute status summary counts
  const statusCounts = useMemo(() => {
    const counts = {
      ALL: tables.length,
      AVAILABLE: 0,
      RESERVED: 0,
      OCCUPIED: 0,
      PROCESSING: 0,
      READY: 0,
      SERVED: 0,
      BILL_REQUESTED: 0,
      ATTENTION: 0
    };
    tables.forEach((t) => {
      if (counts[t.status] !== undefined) {
        counts[t.status]++;
      } else {
        counts.AVAILABLE++;
      }
    });
    return counts;
  }, [tables]);

  // Height of the drawing: enough rows for the tables shown
  const floorHeight = useMemo(() => {
    const n = Math.max(1, (floorStatus?.tables || []).length);
    const cols = n <= 4 ? Math.max(n, 2) : n <= 8 ? 4 : n <= 15 ? 5 : 6;
    return Math.max(300, Math.ceil(n / cols) * 150 + 60);
  }, [floorStatus]);

  // Areas the store uses, in floor order
  const areas = useMemo(() => {
    const first = new Map();
    tables.forEach(t => { if (t.area && (!first.has(t.area) || first.get(t.area) > t.tableNumber)) first.set(t.area, t.tableNumber); });
    return [...first.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
  }, [tables]);
  useEffect(() => { if (areaFilter && !areas.includes(areaFilter)) setAreaFilter(''); }, [areas, areaFilter]);

  // Filtered tables
  const displayedTables = useMemo(() => {
    if (filterStatus === 'ALL') return layoutTables;
    return layoutTables.filter((t) => t.status === filterStatus);
  }, [layoutTables, filterStatus]);

  const handleTableClick = (table) => {
    setSelectedTable(table);
    if (onSelectTable) onSelectTable(table);
  };

  return (
    <div className={`flex flex-col bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden ${className}`}>
      {/* Toolbar: views on the left, zoom on the right */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-0.5 rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5" role="tablist" aria-label="Floor views">
          {[
            // First built-in view, then the host page's extra views, then the rest
            ...views.slice(0, 1).map(id => VIEW_META[id]),
            ...extraViews.map(v => ({ id: v.id, label: v.label, icon: v.icon })),
            ...views.slice(1).map(id => VIEW_META[id]),
          ].filter(Boolean).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={viewMode === id}
              onClick={() => setViewMode(id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${viewMode === id
                ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'}`}
            >
              {Icon && <Icon size={14} />}
              {label}
            </button>
          ))}
        </div>

        {viewMode === 'boxes' && areas.length > 1 && (
          <div className="flex items-center gap-0.5 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5" role="tablist" aria-label="Areas">
            {['', ...areas].map(a => (
              <button key={a || 'all'} type="button" role="tab" aria-selected={areaFilter === a} onClick={() => setAreaFilter(a)}
                className={`flex shrink-0 items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${areaFilter === a
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'}`}>
                {a ? <><Location01Icon size={12} />{a}</> : 'All areas'}
              </button>
            ))}
          </div>
        )}

        {viewMode === 'floor' && (
          <div className="flex items-center gap-0.5 rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.max(0.7, z - 0.15))}
              className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Zoom out"
            >
              <ZoomOutAreaIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => setZoomLevel(1)}
              className="px-1.5 text-xs font-medium tabular-nums text-zinc-500"
              title="Reset zoom"
            >
              {Math.round(zoomLevel * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoomLevel((z) => Math.min(1.4, z + 0.15))}
              className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Zoom in"
            >
              <ZoomInAreaIcon size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Status filters double as the legend; empty statuses are muted, not hidden */}
      {(viewMode === 'floor' || viewMode === 'grid' || viewMode === 'boxes') && (
        <div className="flex items-center gap-1 px-4 py-2 overflow-x-auto border-b border-zinc-100 dark:border-zinc-800/60 scrollbar-none">
          <button
            type="button"
            onClick={() => setFilterStatus('ALL')}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium shrink-0 transition-colors ${filterStatus === 'ALL'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
              : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}
          >
            All <span className="tabular-nums opacity-70">{statusCounts.ALL}</span>
          </button>
          {Object.entries(TABLE_STATUS_CONFIG).map(([statusKey, cfg]) => {
            const count = statusCounts[statusKey] || 0;
            const isActive = filterStatus === statusKey;
            return (
              <button
                key={statusKey}
                type="button"
                onClick={() => setFilterStatus(isActive ? 'ALL' : statusKey)}
                title={cfg.description}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium shrink-0 transition-colors ${isActive
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                  : count === 0
                    ? 'text-zinc-400 dark:text-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}
              >
                <span className={`size-1.5 rounded-full ${cfg.dotColor} ${count === 0 && !isActive ? 'opacity-40' : ''}`} />
                {cfg.label}
                <span className="tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative flex-1 overflow-hidden" ref={containerRef}>
        {tables.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center px-4">
            <div className="w-16 h-16 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mb-4">
              <Restaurant01Icon size={32} className="text-zinc-400" />
            </div>
            <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mb-1">No tables configured</h4>
            <p className="text-xs text-zinc-500 max-w-sm">
              Add tables in your Store Settings to activate the live architectural floor plan and QR dine-in tracking.
            </p>
          </div>
        ) : viewMode === 'boxes' ? (
          <TableBoxes tables={displayedTables} areaFilter={areaFilter} onSelect={handleTableClick} />
        ) : viewMode === 'floor' ? (
          /* Architectural Floor Plan SVG */
          <div className="w-full h-full flex items-center justify-center p-4 bg-zinc-50 dark:bg-zinc-950 relative select-none overflow-auto">
            <div
              style={{
                transform: `scale(${zoomLevel})`,
                transformOrigin: 'center center',
                transition: 'transform 0.15s ease-out'
              }}
              className="w-full max-w-[1100px]"
            >
              <svg viewBox={`0 0 1100 ${floorHeight}`} className="w-full h-auto">
                <rect x="0" y="0" width="1100" height={floorHeight} className="fill-zinc-50 dark:fill-zinc-950" />

                {/* Render All Realistic SVG Tables with Exact Chairs */}
                {displayedTables.map((tbl) => (
                  <SvgTableElement
                    key={tbl.id || tbl.tableNumber}
                    table={tbl}
                    isSelected={selectedTable?.id === tbl.id}
                    onSelect={handleTableClick}
                  />
                ))}
              </svg>
            </div>
          </div>
        ) : extraViews.some(v => v.id === viewMode) ? (
          <div className="p-4">{extraViews.find(v => v.id === viewMode).render()}</div>
        ) : viewMode === 'schedule' ? (
          /* Reservations Schedule & Timeline View */
          <div className="p-6 bg-zinc-50/50 dark:bg-zinc-950 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Calendar01Icon size={18} className="text-pink-600" />
                  Today's Table Schedule & Booking Timeline
                </h4>
                <p className="text-xs text-zinc-500">
                  Overview of all dining reservations, booked slots, and table availability for today.
                </p>
              </div>

              {onBookTable && (
                <button
                  onClick={() => onBookTable(null)}
                  className="px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white font-semibold text-xs rounded-xl gap-1.5 flex items-center transition-colors"
                >
                  <PlusSignIcon size={14} /> New Reservation
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {tables.map((table) => {
                const todayReservations = table.upcomingReservations || [];
                const hasBookings = todayReservations.length > 0;
                const activeRes = table.activeReservation;

                return (
                  <div
                    key={table.id}
                    className={`p-4 rounded-2xl border transition-all bg-white dark:bg-zinc-900 ${activeRes
                        ? 'border-pink-300 dark:border-pink-800/80'
                        : 'border-zinc-200 dark:border-zinc-800'
                      }`}
                  >
                    {/* Header */}
                    <div
                      onClick={() => handleTableClick(table)}
                      className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3 cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-zinc-900 dark:bg-zinc-800 text-white flex flex-col items-center justify-center font-black text-xs leading-none">
                          <span className="text-[7px] text-zinc-400 font-bold uppercase">Table</span>
                          {table.tableNumber}
                        </div>
                        <div>
                          <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100 block group-hover:text-primary transition-colors">
                            {tableName(table)}
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            Capacity: {table.capacity} seats • {table.shape === 'round' ? 'Round' : 'Rectangular'}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${TABLE_STATUS_CONFIG[table.status]?.bgColor
                          }`}
                      >
                        {TABLE_STATUS_CONFIG[table.status]?.label}
                      </span>
                    </div>

                    {/* Today's Schedule */}
                    <div className="mt-3 space-y-2">
                      <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider block">
                        Today's Bookings ({todayReservations.length})
                      </span>

                      {hasBookings ? (
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {todayReservations.map((res) => {
                            const isCurrent = res.id === activeRes?.id;
                            const startTime = new Date(res.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                            const endTime = new Date(res.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                            return (
                              <div
                                key={res.id}
                                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${isCurrent
                                    ? 'bg-pink-500/10 border-pink-500/30 text-pink-700 dark:text-pink-300'
                                    : 'bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                                  }`}
                              >
                                <div>
                                  <div className="font-bold flex items-center gap-1.5">
                                    <span>{res.guestName}</span>
                                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-white/40 dark:bg-zinc-900/40 font-semibold">
                                      {res.partySize || table.capacity} covers
                                    </span>
                                  </div>
                                  <div className="text-[11px] opacity-80 mt-0.5 flex items-center gap-2">
                                    <span>{startTime} - {endTime}</span>
                                    <span>•</span>
                                    <a href={`tel:${res.guestPhone}`} className="hover:underline font-medium">
                                      {res.guestPhone}
                                    </a>
                                  </div>
                                </div>

                                {res.status === 'CONFIRMED' && onSeatReservation && (
                                  <button
                                    onClick={() => onSeatReservation(res.id, table.id)}
                                    className="h-7 text-[11px] px-2.5 bg-pink-600 hover:bg-pink-700 text-white font-semibold rounded-lg shrink-0 transition-colors flex items-center justify-center"
                                  >
                                    Seat
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-center py-4 bg-zinc-50 dark:bg-zinc-800/30 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-zinc-400 text-xs">
                          No bookings scheduled today
                        </div>
                      )}
                    </div>

                    {/* Footer Quick Action */}
                    <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs">
                      <button
                        onClick={() => handleTableClick(table)}
                        className="text-primary hover:underline font-semibold"
                      >
                        Inspect Details →
                      </button>

                      {onBookTable && (
                        <button
                          onClick={() => onBookTable(table)}
                          className="text-pink-600 hover:text-pink-700 dark:text-pink-400 font-semibold flex items-center gap-1"
                        >
                          <PlusSignIcon size={12} /> Book Slot
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Table Grid Cards View */
          <div className="p-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 bg-zinc-50/50 dark:bg-zinc-950">
            {displayedTables.map((tbl) => {
              const cfg = TABLE_STATUS_CONFIG[tbl.status] || TABLE_STATUS_CONFIG.AVAILABLE;
              const isSelected = selectedTable?.id === tbl.id;
              return (
                <div
                  key={tbl.id || tbl.tableNumber}
                  onClick={() => handleTableClick(tbl)}
                  className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col items-center justify-between gap-2 bg-white dark:bg-zinc-900 ${isSelected
                      ? 'ring-2 ring-primary border-transparent'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                      {tableName(tbl)}
                    </span>
                    <span className={`w-2.5 h-2.5 rounded-full ${cfg.dotColor} ${tbl.status === 'ATTENTION' ? 'animate-ping' : ''}`} />
                  </div>

                  {/* SVG Table graphic inside card */}
                  <div className="w-20 h-20 my-1 flex items-center justify-center pointer-events-none">
                    <svg viewBox="-55 -55 110 110" className="w-full h-full overflow-visible">
                      <SvgTableElement
                        table={{ ...tbl, x: 0, y: 0 }}
                        isSelected={isSelected}
                        onSelect={() => { }}
                      />
                    </svg>
                  </div>

                  <span className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-semibold border ${cfg.bgColor}`}>
                    {cfg.label}
                  </span>

                  <div className="w-full text-xs text-zinc-500 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex justify-between items-center">
                    <span>{tbl.capacity} seats</span>
                    {tbl.currentOrder ? (
                      <span className="font-bold text-zinc-900 dark:text-zinc-200">
                        {tbl.isPaid ? 'Paid' : `₹${Math.round(tbl.unpaidTotal ?? tbl.currentOrder.totalAmount).toLocaleString('en-IN')}`}
                      </span>
                    ) : tbl.activeReservation ? (
                      <span className="font-bold text-pink-600 dark:text-pink-400">
                        Reserved
                      </span>
                    ) : (
                      <span className="text-zinc-400">Available</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Table Overview Modal Dialog (For All Tabs: Floor Plan, Schedule, Grid) */}
      <Dialog
        open={Boolean(selectedTable)}
        onOpenChange={(open) => {
          if (!open) setSelectedTable(null);
        }}
      >
        <DialogContent className="sm:max-w-[620px] max-h-[88vh] overflow-y-auto p-0 gap-0 border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 rounded-2xl">
          {selectedTable && (
            <div className="flex flex-col">
              {/* Modal Header */}
              <div className="p-6 pb-4 border-b border-zinc-100 dark:border-zinc-800 flex items-start gap-4">
                <div
                  className="w-14 h-14 rounded-2xl flex flex-col items-center justify-center font-black text-xl text-white shrink-0"
                  style={{ backgroundColor: TABLE_STATUS_CONFIG[selectedTable.status]?.color || '#10B981' }}
                >
                  <span className="text-[10px] font-bold uppercase opacity-80 leading-none">Table</span>
                  {selectedTable.tableNumber}
                </div>

                <div className="flex-1 min-w-0 pr-6">
                  <div className="flex items-center gap-2 flex-wrap">
                    <DialogTitle className="text-xl font-black text-zinc-900 dark:text-zinc-50">
                      {tableName(selectedTable)}
                    </DialogTitle>
                    {selectedTable.activePin && (
                      <span className="text-xs bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 rounded-full font-bold">
                        PIN: {selectedTable.activePin}
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${TABLE_STATUS_CONFIG[selectedTable.status]?.bgColor
                        }`}
                    >
                      {TABLE_STATUS_CONFIG[selectedTable.status]?.label}
                    </span>
                  </div>
                  <DialogDescription className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    Capacity: {selectedTable.capacity || 4} chairs • {selectedTable.shape === 'round' ? 'Round table' : 'Rectangular table'} • {TABLE_STATUS_CONFIG[selectedTable.status]?.description}
                  </DialogDescription>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5">
                {/* Active Waiter Call Alert */}
                {selectedTable.hasWaiterCall && selectedTable.activeWaiterCalls?.length > 0 && (
                  <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
                    <div className="flex items-center gap-2.5 text-xs">
                      <AlertCircleIcon size={20} className="shrink-0 animate-bounce text-red-500" />
                      <div>
                        <span className="font-bold block">Active Customer Assistance Call</span>
                        <span className="opacity-90">Type: {selectedTable.activeWaiterCalls[0].type}</span>
                      </div>
                    </div>
                    {onResolveWaiterCall && (
                      <Button
                        onClick={async () => {
                          if (isResolvingCall) return;
                          const callId = selectedTable.activeWaiterCalls[0]?.id;
                          if (!callId) return;
                          try {
                            setIsResolvingCall(true);
                            await onResolveWaiterCall(callId);
                            // Optimistically clear the alert and update table status immediately
                            setSelectedTable((prev) => {
                              if (!prev) return null;
                              let newStatus = 'AVAILABLE';
                              if (prev.currentOrder) {
                                if (prev.currentOrder.status === 'READY') newStatus = 'READY';
                                else if (prev.currentOrder.status === 'PROCESSING') newStatus = 'PROCESSING';
                                else if (prev.currentOrder.status === 'SERVED') newStatus = 'SERVED';
                                else newStatus = 'OCCUPIED';
                              } else if (prev.activeReservation) {
                                newStatus = 'RESERVED';
                              }
                              return {
                                ...prev,
                                hasWaiterCall: false,
                                activeWaiterCalls: [],
                                status: newStatus
                              };
                            });
                          } catch (err) {
                            console.error('Resolve call error:', err);
                          } finally {
                            setIsResolvingCall(false);
                          }
                        }}
                        disabled={isResolvingCall}
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 h-8 rounded-lg flex items-center gap-1.5 shrink-0 transition-all"
                      >
                        <Tick02Icon size={14} />
                        {isResolvingCall ? 'Resolving...' : 'Resolve Call'}
                      </Button>
                    )}
                  </div>
                )}

                {/* Active Dining Order Breakdown */}
                {selectedTable.currentOrder ? (
                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800 text-xs">
                      <div className="flex items-center gap-2">
                        <Restaurant01Icon size={16} className="text-blue-500" />
                        <span className="font-bold text-zinc-900 dark:text-zinc-100">
                          Active Dining Order
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold text-[10px]">
                          {selectedTable.currentOrder.status}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-400">
                        Origin: <span className="font-semibold text-zinc-600 dark:text-zinc-300">{selectedTable.currentOrder.origin}</span>
                      </span>
                    </div>

                    {/* Items list with individual prices */}
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {selectedTable.currentOrder.items?.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg hover:bg-white dark:hover:bg-zinc-800/50 transition-colors">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-zinc-800 dark:text-zinc-200">{item.name}</span>
                            <span className="text-[11px] font-semibold text-zinc-400 px-1.5 py-0.2 bg-zinc-200/60 dark:bg-zinc-800 rounded">
                              x{item.quantity}
                            </span>
                          </div>
                          <span className="font-bold text-zinc-700 dark:text-zinc-300">
                            ₹{((item.priceAtOrder || 0) * (item.quantity || 1)).toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Total Amount in Rupee (Clean & Accurate) */}
                    <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                      <div>
                        <span className="text-xs text-zinc-500 block">Running bill</span>
                        <span className="text-[11px] text-zinc-400">
                          Latest order ₹{Number(selectedTable.currentOrder.totalAmount).toLocaleString('en-IN')} · {selectedTable.currentOrder.itemsCount || selectedTable.currentOrder.items?.length || 0} items
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-2xl font-black text-zinc-900 dark:text-zinc-50 block">
                          {selectedTable.isPaid ? 'Paid' : `₹${Number(selectedTable.unpaidTotal ?? selectedTable.currentOrder.totalAmount).toLocaleString('en-IN')}`}
                        </span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                          {selectedTable.currentOrder.paymentModel === 'PREPAID' ? 'Prepaid Order' : 'Postpaid Dining'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                    <Restaurant01Icon size={16} />
                    <span>No active dining order on {tableName(selectedTable)}. Ready for guests.</span>
                  </div>
                )}

                {/* Today's Booking Schedule Timeline */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Calendar01Icon size={15} className="text-pink-600" />
                      Today's Booking Timeline ({(selectedTable.upcomingReservations || []).length})
                    </h5>
                    {onBookTable && (
                      <Button
                        onClick={() => {
                          const tbl = selectedTable;
                          setSelectedTable(null);
                          onBookTable(tbl);
                        }}
                      > Book Slot
                      </Button>
                    )}
                  </div>

                  {(selectedTable.upcomingReservations || []).length > 0 ? (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {selectedTable.upcomingReservations.map((res) => {
                        const startTime = new Date(res.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const endTime = new Date(res.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const isCurrent = res.id === selectedTable.activeReservation?.id;

                        return (
                          <div
                            key={res.id}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${isCurrent
                                ? 'bg-pink-500/10 border-pink-500/30 text-pink-800 dark:text-pink-300'
                                : 'bg-zinc-50 dark:bg-zinc-900/50 border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200'
                              }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold flex items-center gap-2">
                                <span className="truncate">{res.guestName}</span>
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-white dark:bg-zinc-800 font-semibold text-zinc-600 dark:text-zinc-400 border border-zinc-200/50 dark:border-zinc-700">
                                  {res.partySize || selectedTable.capacity} Guests
                                </span>
                                {isCurrent && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-pink-500 text-white font-bold uppercase tracking-wider">
                                    Current
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-zinc-700 dark:text-zinc-300">{startTime} - {endTime}</span>
                                <span>•</span>
                                <a href={`tel:${res.guestPhone}`} className="text-primary hover:underline">
                                  {res.guestPhone}
                                </a>
                              </div>
                              {res.notes && (
                                <div className="text-[10px] italic text-zinc-400 mt-1 truncate">"{res.notes}"</div>
                              )}
                            </div>

                            {res.status === 'CONFIRMED' && onSeatReservation && (
                              <button
                                onClick={() => {
                                  onSeatReservation(res.id, selectedTable.id);
                                  setSelectedTable(null);
                                }}
                                className="px-3 py-1.5 bg-pink-600 hover:bg-pink-700 text-white font-semibold rounded-lg text-xs transition-colors shrink-0"
                              >
                                Seat Guests
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-4 bg-zinc-50/50 dark:bg-zinc-900/30 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-zinc-400 text-xs flex items-center justify-center gap-2">
                      <InformationCircleIcon size={15} />
                      <span>No reservations scheduled for {tableName(selectedTable)} today. Table is available for walk-ins.</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-zinc-50 dark:bg-zinc-900/80 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                <button
                  onClick={() => setSelectedTable(null)}
                  className="px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold transition-colors"
                >
                  Close
                </button>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {(selectedTable.currentOrder || selectedTable.activePin) && onMoveBill && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        const tbl = selectedTable;
                        setSelectedTable(null);
                        onMoveBill(tbl);
                      }}
                    >
                      Move bill
                    </Button>
                  )}
                  {(selectedTable.currentOrder || selectedTable.activePin || selectedTable.hasWaiterCall) && onFreeTable && (
                    <Button
                      variant="outline"
                      className={selectedTable.isPaid ? 'border-emerald-400 text-emerald-700 dark:text-emerald-400' : ''}
                      onClick={() => {
                        const tbl = selectedTable;
                        setSelectedTable(null);
                        onFreeTable(tbl);
                      }}
                    >
                      Free table
                    </Button>
                  )}
                  {onBookTable && (
                    <Button
                      onClick={() => {
                        const tbl = selectedTable;
                        setSelectedTable(null);
                        onBookTable(tbl);
                      }}
                      variant="secondary" 
                      className="rounded-r-none"
                    >
                      Book This Table
                    </Button>
                  )}

                  {onOpenPOS && (
                    <Button
                      onClick={() => {
                        const num = selectedTable.tableNumber;
                        setSelectedTable(null);
                        onOpenPOS(num);
                      }}
                      className="rounded-l-none"
                    >
                      <Restaurant01Icon size={14} />
                      {selectedTable.currentOrder ? 'Manage in POS' : 'Punch Order in POS'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
