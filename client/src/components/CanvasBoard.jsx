import React, { useEffect, useRef } from "react";

export default function CanvasBoard({ strokes = [], onStart, onMove, onEnd, disabled = false }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);

  const render = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    for (const stroke of strokes) {
      const pts = stroke.points || [];
      if (!pts.length) continue;
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = stroke.size || 4;
      ctx.strokeStyle = stroke.tool === "eraser" ? "#ffffff" : (stroke.color || "#222");
      ctx.fillStyle = ctx.strokeStyle;
      if (pts.length === 1) {
        ctx.beginPath(); ctx.arc(pts[0].x*w, pts[0].y*h, (stroke.size || 4)/2, 0, Math.PI*2); ctx.fill();
      } else {
        ctx.beginPath(); ctx.moveTo(pts[0].x*w, pts[0].y*h);
        pts.slice(1).forEach(p => ctx.lineTo(p.x*w, p.y*h)); ctx.stroke();
      }
      ctx.restore();
    }
  };
  useEffect(() => {
    render();
    const observer = new ResizeObserver(render);
    if (canvasRef.current) observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [strokes]);

  const coords = e => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX-r.left)/r.width)), y: Math.max(0, Math.min(1, (e.clientY-r.top)/r.height)) };
  };
  const down = e => {
    if (disabled) return;
    e.preventDefault(); canvasRef.current.setPointerCapture(e.pointerId); drawing.current = true; onStart?.(coords(e));
  };
  const move = e => { if (drawing.current) { e.preventDefault(); onMove?.(coords(e)); } };
  const up = e => { if (drawing.current) { drawing.current = false; onEnd?.(); } };
  return <canvas ref={canvasRef} className="drawing-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up} aria-label="Shared drawing canvas" />;
}
