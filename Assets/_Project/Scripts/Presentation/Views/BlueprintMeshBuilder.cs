using System.Collections.Generic;
using UnityEngine;

namespace Starbase.Presentation.Views
{
    /// <summary>
    /// Immediate-style retained mesh assembly for the blueprint art kit. All geometry is generated once
    /// at build/reveal time into a single Mesh per material; runtime animation only moves transforms,
    /// material properties or pooled objects. Colors are stored linear for URP linear rendering.
    /// </summary>
    public sealed class BlueprintMeshBuilder
    {
        private static readonly List<Vector3> SharedRing = new List<Vector3>(64);

        private readonly List<Vector3> _vertices = new List<Vector3>(4096);
        private readonly List<Color> _colors = new List<Color>(4096);
        private readonly List<Vector2> _uvs = new List<Vector2>(4096);
        private readonly List<int> _indices = new List<int>(8192);

        public int VertexCount { get { return _vertices.Count; } }

        public void Clear()
        {
            _vertices.Clear();
            _colors.Clear();
            _uvs.Clear();
            _indices.Clear();
        }

        /// <summary>Uploads the accumulated geometry. Triangles are 32-bit so large stages stay in one draw.</summary>
        public void Apply(Mesh mesh)
        {
            mesh.Clear();
            mesh.SetVertices(_vertices);
            mesh.SetColors(_colors);
            mesh.SetUVs(0, _uvs);
            mesh.SetTriangles(_indices, 0, false);
            mesh.bounds = new Bounds(new Vector3(0f, 0f, -2f), new Vector3(16f, 20f, 12f));
        }

        public static Color Linear(Color srgb, float alpha)
        {
            Color linear = srgb.linear;
            linear.a = alpha;
            return linear;
        }

        /// <summary>Adds a flat convex fan. The Line shader treats uv.y = 0.5 as a solid fill with no halo.</summary>
        public void Fill(Color linearColor, float x0, float y0, float x1, float y1, float z)
        {
            int start = _vertices.Count;
            Vector2 uv = new Vector2(0.5f, 0.5f);
            _vertices.Add(new Vector3(x0, y0, z)); _colors.Add(linearColor); _uvs.Add(uv);
            _vertices.Add(new Vector3(x1, y0, z)); _colors.Add(linearColor); _uvs.Add(uv);
            _vertices.Add(new Vector3(x1, y1, z)); _colors.Add(linearColor); _uvs.Add(uv);
            _vertices.Add(new Vector3(x0, y1, z)); _colors.Add(linearColor); _uvs.Add(uv);
            _indices.Add(start); _indices.Add(start + 1); _indices.Add(start + 2);
            _indices.Add(start); _indices.Add(start + 2); _indices.Add(start + 3);
        }

        /// <summary>Fills a convex polygon given counter-clockwise or clockwise input (culling is off).</summary>
        public void FillConvex(Color linearColor, IList<Vector2> points, float z)
        {
            if (points == null || points.Count < 3) { return; }
            int start = _vertices.Count;
            Vector2 uv = new Vector2(0.5f, 0.5f);
            for (int i = 0; i < points.Count; i++)
            {
                _vertices.Add(new Vector3(points[i].x, points[i].y, z));
                _colors.Add(linearColor);
                _uvs.Add(uv);
            }
            for (int i = 1; i < points.Count - 1; i++)
            {
                _indices.Add(start); _indices.Add(start + i); _indices.Add(start + i + 1);
            }
        }

        /// <summary>Adds a single glowing butt-capped stroke. Width is the full halo width in world units.</summary>
        public void Line(Vector3 a, Vector3 b, float width, Color linearColor)
        {
            float dx = b.x - a.x;
            float dy = b.y - a.y;
            float lengthSq = dx * dx + dy * dy;
            if (lengthSq < 1e-12f || width <= 0f) { return; }
            float inv = (width * 0.5f) / Mathf.Sqrt(lengthSq);
            float nx = -dy * inv;
            float ny = dx * inv;
            int start = _vertices.Count;
            _vertices.Add(new Vector3(a.x - nx, a.y - ny, a.z)); _colors.Add(linearColor); _uvs.Add(new Vector2(0f, 0f));
            _vertices.Add(new Vector3(a.x + nx, a.y + ny, a.z)); _colors.Add(linearColor); _uvs.Add(new Vector2(0f, 1f));
            _vertices.Add(new Vector3(b.x + nx, b.y + ny, b.z)); _colors.Add(linearColor); _uvs.Add(new Vector2(1f, 1f));
            _vertices.Add(new Vector3(b.x - nx, b.y - ny, b.z)); _colors.Add(linearColor); _uvs.Add(new Vector2(1f, 0f));
            _indices.Add(start); _indices.Add(start + 1); _indices.Add(start + 2);
            _indices.Add(start); _indices.Add(start + 2); _indices.Add(start + 3);
        }

        public void Line2(float x0, float y0, float x1, float y1, float z, float width, Color linearColor)
        {
            Line(new Vector3(x0, y0, z), new Vector3(x1, y1, z), width, linearColor);
        }

        public void StrokeRect(float x0, float y0, float x1, float y1, float z, float width, Color linearColor)
        {
            Line2(x0, y0, x1, y0, z, width, linearColor);
            Line2(x1, y0, x1, y1, z, width, linearColor);
            Line2(x1, y1, x0, y1, z, width, linearColor);
            Line2(x0, y1, x0, y0, z, width, linearColor);
        }

        public void Polyline(IList<Vector2> points, bool closed, float z, float width, Color linearColor)
        {
            if (points == null || points.Count < 2) { return; }
            for (int i = 0; i < points.Count - 1; i++)
            {
                Line2(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, z, width, linearColor);
            }
            if (closed)
            {
                int last = points.Count - 1;
                Line2(points[last].x, points[last].y, points[0].x, points[0].y, z, width, linearColor);
            }
        }

        /// <summary>Draws an anti-aliased polyline arc as a single smooth circle (round joins via segments).</summary>
        public void Circle(float cx, float cy, float radius, int segments, float z, float width, Color linearColor, bool closed = true)
        {
            if (radius <= 0f || segments < 3) { return; }
            SharedRing.Clear();
            float step = Mathf.PI * 2f / segments;
            float prevX = cx + radius;
            float prevY = cy;
            for (int i = 1; i <= segments; i++)
            {
                float angle = step * i;
                float x = cx + Mathf.Cos(angle) * radius;
                float y = cy + Mathf.Sin(angle) * radius;
                Line2(prevX, prevY, x, y, z, width, linearColor);
                prevX = x; prevY = y;
            }
        }

        /// <summary>Dashed segment helper; dash and gap are world lengths.</summary>
        public void DashedLine(Vector3 a, Vector3 b, float dash, float gap, float width, Color linearColor)
        {
            float dx = b.x - a.x;
            float dy = b.y - a.y;
            float total = Mathf.Sqrt(dx * dx + dy * dy);
            if (total <= 1e-6f) { return; }
            float period = dash + gap;
            if (period <= 1e-6f) { Line(a, b, width, linearColor); return; }
            float ux = dx / total;
            float uy = dy / total;
            for (float t = 0f; t < total; t += period)
            {
                float end = Mathf.Min(t + dash, total);
                Line2(a.x + ux * t, a.y + uy * t, a.x + ux * end, a.y + uy * end, a.z, width, linearColor);
            }
        }

        /// <summary>Unit disc used by the radial Glow shader; uv.x carries the normalised radius.</summary>
        public static Mesh BuildUnitDisc(int segments)
        {
            Vector3[] vertices = new Vector3[segments + 1];
            Vector2[] uvs = new Vector2[segments + 1];
            Color[] colors = new Color[segments + 1];
            int[] indices = new int[segments * 3];
            vertices[0] = Vector3.zero;
            uvs[0] = new Vector2(0f, 0.5f);
            colors[0] = Color.white;
            for (int i = 0; i < segments; i++)
            {
                float angle = Mathf.PI * 2f * i / segments;
                vertices[i + 1] = new Vector3(Mathf.Cos(angle), Mathf.Sin(angle), 0f);
                uvs[i + 1] = new Vector2(1f, 0.5f);
                colors[i + 1] = Color.white;
                indices[i * 3] = 0;
                indices[i * 3 + 1] = i + 1;
                indices[i * 3 + 2] = i + 2 > segments ? 1 : i + 2;
            }
            Mesh mesh = new Mesh();
            mesh.name = "BlueprintUnitDisc";
            mesh.vertices = vertices;
            mesh.uv = uvs;
            mesh.colors = colors;
            mesh.triangles = indices;
            mesh.bounds = new Bounds(Vector3.zero, new Vector3(2.2f, 2.2f, 0.2f));
            return mesh;
        }
    }
}
