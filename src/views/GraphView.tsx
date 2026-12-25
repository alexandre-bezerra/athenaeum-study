import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Network, RefreshCw } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { extractWikilinks } from '../lib/markdownMath';
import type { RouteId } from '../types/study';

interface GraphViewProps {
  onNavigate: (route: RouteId, payload?: { noteId?: string; readingId?: string }) => void;
}

interface SimNode {
  id: string;
  label: string;
  kind: 'note' | 'proof' | 'article' | 'reading';
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  targetRoute: RouteId;
  targetId: string;
}

interface SimEdge {
  source: string;
  target: string;
}

export const GraphView: React.FC<GraphViewProps> = ({ onNavigate }) => {
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const readings = useLiveQuery(() => db.readings.toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [hoveredNode, setHoveredNode] = useState<SimNode | null>(null);
  const [seedTick, setSeedTick] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const edgesRef = useRef<SimEdge[]>([]);
  const dragNodeRef = useRef<SimNode | null>(null);

  const graphData = useMemo(() => {
    const subMap = new Map(subjects.map((s) => [s.id, s]));
    const filteredNotes = notes.filter(
      (n) => filterSubject === 'all' || n.subjectId === filterSubject
    );
    const filteredReadings = readings.filter((r) => {
      if (filterSubject === 'all') return true;
      const ids = r.subjectIds && r.subjectIds.length > 0 ? r.subjectIds : r.subjectId ? [r.subjectId] : [];
      return ids.includes(filterSubject);
    });

    const titleToId = new Map(filteredNotes.map((n) => [n.title.toLowerCase(), n.id]));
    const simNodes: SimNode[] = [];
    const simEdges: SimEdge[] = [];

    const total = filteredNotes.length + filteredReadings.length;
    let idx = 0;

    for (const n of filteredNotes) {
      const angle = (idx / Math.max(1, total)) * Math.PI * 2;
      idx++;
      const sub = subMap.get(n.subjectId || '');
      simNodes.push({
        id: n.id,
        label: n.title,
        kind: n.type === 'proof' ? 'proof' : n.type === 'article' ? 'article' : 'note',
        color: sub?.color || '#818cf8',
        x: 420 + Math.cos(angle) * 180 + (Math.random() - 0.5) * 40,
        y: 280 + Math.sin(angle) * 140 + (Math.random() - 0.5) * 40,
        vx: 0,
        vy: 0,
        radius: n.type === 'proof' ? 11 : 9,
        targetRoute: 'studio',
        targetId: n.id,
      });

      for (const link of extractWikilinks(n.content)) {
        const targetId = titleToId.get(link.toLowerCase());
        if (targetId && targetId !== n.id) {
          simEdges.push({ source: n.id, target: targetId });
        }
      }
      if (n.readingId && filteredReadings.some((r) => r.id === n.readingId)) {
        simEdges.push({ source: n.id, target: n.readingId });
      }
    }

    for (const r of filteredReadings) {
      const angle = (idx / Math.max(1, total)) * Math.PI * 2;
      idx++;
      simNodes.push({
        id: r.id,
        label: `📚 ${r.title}`,
        kind: 'reading',
        color: '#10b981',
        x: 420 + Math.cos(angle) * 210,
        y: 280 + Math.sin(angle) * 165,
        vx: 0,
        vy: 0,
        radius: 10,
        targetRoute: 'readings',
        targetId: r.id,
      });
    }

    return { simNodes, simEdges };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, readings, subjects, filterSubject, seedTick]);

  useEffect(() => {
    nodesRef.current = graphData.simNodes.map((n) => ({ ...n }));
    edgesRef.current = graphData.simEdges;
  }, [graphData]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      if (!rect) return;
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const step = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      const width = rect?.width || 800;
      const height = rect?.height || 520;
      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));

      // Force simulation
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        // Center pull
        a.vx += (width / 2 - a.x) * 0.0012;
        a.vy += (height / 2 - a.y) * 0.0012;

        // Repulsion
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 1;
          const dist = Math.sqrt(distSq);
          const force = 2600 / distSq;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }

      // Spring attraction along edges
      for (const e of edges) {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const desired = 145;
        const k = (dist - desired) * 0.008;
        const fx = (dx / dist) * k;
        const fy = (dy / dist) * k;
        s.vx += fx;
        s.vy += fy;
        t.vx -= fx;
        t.vy -= fy;
      }

      for (const n of nodes) {
        if (dragNodeRef.current?.id === n.id) continue;
        n.vx *= 0.86;
        n.vy *= 0.86;
        n.x = Math.max(40, Math.min(width - 40, n.x + n.vx));
        n.y = Math.max(40, Math.min(height - 40, n.y + n.vy));
      }

      // Render
      ctx.clearRect(0, 0, width, height);
      const isDark = document.documentElement.classList.contains('dark');

      // Draw edges
      for (const e of edges) {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) continue;
        const isHighlighted =
          hoveredNode && (hoveredNode.id === s.id || hoveredNode.id === t.id);
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = isHighlighted
          ? '#818cf8'
          : isDark
          ? 'rgba(148,163,184,0.22)'
          : 'rgba(100,116,139,0.28)';
        ctx.lineWidth = isHighlighted ? 2.2 : 1.2;
        ctx.stroke();
      }

      // Draw nodes
      for (const n of nodes) {
        const isHov = hoveredNode?.id === n.id;
        ctx.beginPath();
        if (n.kind === 'reading') {
          // Diamond shape for readings
          ctx.moveTo(n.x, n.y - n.radius - 2);
          ctx.lineTo(n.x + n.radius + 2, n.y);
          ctx.lineTo(n.x, n.y + n.radius + 2);
          ctx.lineTo(n.x - n.radius - 2, n.y);
          ctx.closePath();
        } else {
          ctx.arc(n.x, n.y, isHov ? n.radius + 3 : n.radius, 0, Math.PI * 2);
        }
        ctx.fillStyle = n.color;
        ctx.fill();

        if (isHov || n.kind === 'proof') {
          ctx.lineWidth = isHov ? 3 : 2;
          ctx.strokeStyle = isDark ? '#f8fafc' : '#0f172a';
          ctx.stroke();
        }

        // Label
        ctx.font = `${isHov ? '600 12px' : '500 11px'} Inter, sans-serif`;
        ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
        ctx.textAlign = 'center';
        const shortLabel = n.label.length > 28 ? n.label.slice(0, 27) + '…' : n.label;
        ctx.fillText(shortLabel, n.x, n.y + n.radius + 15);
      }

      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [hoveredNode]);

  const findNodeAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return (
      nodesRef.current.find((n) => {
        const dx = n.x - x;
        const dy = n.y - y;
        return Math.sqrt(dx * dx + dy * dy) <= n.radius + 8;
      }) || null
    );
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (dragNodeRef.current) {
      const rect = canvas.getBoundingClientRect();
      dragNodeRef.current.x = e.clientX - rect.left;
      dragNodeRef.current.y = e.clientY - rect.top;
      return;
    }
    const found = findNodeAt(e.clientX, e.clientY);
    setHoveredNode(found);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const found = findNodeAt(e.clientX, e.clientY);
    if (found) dragNodeRef.current = found;
  };

  const handleMouseUp = () => {
    dragNodeRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const found = findNodeAt(e.clientX, e.clientY);
    if (!found) return;
    if (found.targetRoute === 'studio') {
      onNavigate('studio', { noteId: found.targetId });
    } else {
      onNavigate('readings', { readingId: found.targetId });
    }
  };

  return (
    <div className="flex h-[calc(100vh-5.5rem)] flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <Network className="h-6 w-6 text-[var(--accent)]" />
            Grafo de Conhecimento Interativo
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Arraste nós para explorar conexões entre notas, teoremas e leituras. Clique duplo abre o objeto.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">Todas as disciplinas</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSeedTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reorganizar
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          className="h-full w-full cursor-grab active:cursor-grabbing"
        />

        {/* Legend */}
        <div className="pointer-events-none absolute bottom-4 left-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 px-3.5 py-2 text-[11px] text-[var(--text-secondary)] backdrop-blur-sm">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400 border border-white" />
            Demonstração
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
            Nota / Artigo
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rotate-45 bg-emerald-400" />
            Leitura / Livro
          </span>
          <span className="text-[var(--text-muted)]">
            · {graphData.simNodes.length} nós · {graphData.simEdges.length} conexões
          </span>
        </div>

        {hoveredNode && (
          <div className="pointer-events-none absolute top-4 right-4 max-w-xs rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)]/95 px-3.5 py-2.5 text-xs shadow-lg backdrop-blur-sm">
            <div className="font-semibold text-[var(--text-primary)]">{hoveredNode.label}</div>
            <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Clique duplo para abrir em {hoveredNode.targetRoute === 'studio' ? 'Estúdio' : 'Leituras'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
