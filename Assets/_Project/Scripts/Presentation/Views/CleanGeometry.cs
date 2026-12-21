using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Starbase.Presentation.Views
{
    /// <summary>Small cached family of revolved airframe meshes. Meshes are pure render data.</summary>
    public static class CleanMeshes
    {
        private static Mesh _sphere;
        private static Mesh _cylinder;
        private static Mesh _tank;
        private static Mesh _ogive;
        private static Mesh _bell;
        private static Mesh _cube;
        private static Mesh _flameWarm;
        private static Mesh _flameCool;

        public static Mesh Cube { get { if (_cube == null) { _cube = BuildCube(); } return _cube; } }
        public static Mesh Sphere { get { if (_sphere == null) { _sphere = Lathe("CleanPearl", SphereProfile(12), 28); } return _sphere; } }
        public static Mesh Cylinder { get { if (_cylinder == null) { _cylinder = Lathe("CleanBevel", BevelProfile(), 24); } return _cylinder; } }
        public static Mesh Tank { get { if (_tank == null) { _tank = Lathe("CleanTank", TankProfile(), 28); } return _tank; } }
        public static Mesh Ogive { get { if (_ogive == null) { _ogive = Lathe("CleanOgive", OgiveProfile(), 28); } return _ogive; } }
        public static Mesh Bell { get { if (_bell == null) { _bell = Lathe("CleanBell", BellProfile(), 24); } return _bell; } }
        public static Mesh FlameWarm { get { if (_flameWarm == null) { _flameWarm = BuildFlame(false); } return _flameWarm; } }
        public static Mesh FlameCool { get { if (_flameCool == null) { _flameCool = BuildFlame(true); } return _flameCool; } }

        private static List<Vector2> SphereProfile(int rings)
        {
            var p = new List<Vector2>();
            for (int i = 0; i <= rings; i++)
            {
                float a = Mathf.PI * i / rings;
                p.Add(new Vector2(0.5f * Mathf.Sin(a), -0.5f * Mathf.Cos(a)));
            }
            return p;
        }

        private static List<Vector2> BevelProfile()
        {
            return new List<Vector2>
            {
                new Vector2(0f, -1f), new Vector2(0.30f, -0.992f), new Vector2(0.43f, -0.956f),
                new Vector2(0.492f, -0.89f), new Vector2(0.5f, -0.80f), new Vector2(0.5f, 0.80f),
                new Vector2(0.492f, 0.89f), new Vector2(0.43f, 0.956f), new Vector2(0.30f, 0.992f), new Vector2(0f, 1f)
            };
        }

        private static List<Vector2> TankProfile()
        {
            return new List<Vector2>
            {
                new Vector2(0f, -1f), new Vector2(0.13f, -0.997f), new Vector2(0.25f, -0.982f), new Vector2(0.36f, -0.95f),
                new Vector2(0.44f, -0.89f), new Vector2(0.485f, -0.80f), new Vector2(0.5f, -0.69f),
                new Vector2(0.5f, -0.52f), new Vector2(0.5f, 0.52f), new Vector2(0.5f, 0.69f),
                new Vector2(0.485f, 0.80f), new Vector2(0.44f, 0.89f), new Vector2(0.36f, 0.95f),
                new Vector2(0.25f, 0.982f), new Vector2(0.13f, 0.997f), new Vector2(0f, 1f)
            };
        }

        private static List<Vector2> OgiveProfile()
        {
            return new List<Vector2>
            {
                new Vector2(0f, -1f), new Vector2(0.24f, -1f), new Vector2(0.36f, -0.985f), new Vector2(0.46f, -0.92f),
                new Vector2(0.5f, -0.78f), new Vector2(0.5f, -0.28f), new Vector2(0.485f, 0.02f),
                new Vector2(0.45f, 0.29f), new Vector2(0.39f, 0.51f), new Vector2(0.30f, 0.72f),
                new Vector2(0.195f, 0.89f), new Vector2(0.085f, 0.982f), new Vector2(0f, 1f)
            };
        }

        private static List<Vector2> BellProfile()
        {
            return new List<Vector2>
            {
                new Vector2(0.22f, 1f), new Vector2(0.275f, 0.99f), new Vector2(0.30f, 0.82f), new Vector2(0.33f, 0.53f),
                new Vector2(0.385f, 0.18f), new Vector2(0.46f, -0.24f), new Vector2(0.56f, -0.62f),
                new Vector2(0.68f, -0.89f), new Vector2(0.72f, -0.98f), new Vector2(0.66f, -1f), new Vector2(0.40f, -0.95f), new Vector2(0f, -0.92f)
            };
        }

        private static Mesh Lathe(string name, List<Vector2> profile, int segments)
        {
            int rings = profile.Count;
            int stride = segments + 1;
            var vertices = new List<Vector3>(rings * stride);
            var normals = new List<Vector3>(rings * stride);
            for (int r = 0; r < rings; r++)
            {
                Vector2 prev = profile[Mathf.Max(0, r - 1)];
                Vector2 next = profile[Mathf.Min(rings - 1, r + 1)];
                Vector2 tangent = next - prev;
                Vector2 normal2 = new Vector2(tangent.y, -tangent.x);
                if (normal2.sqrMagnitude < 1e-10f) { normal2 = new Vector2(1f, 0f); }
                normal2.Normalize();
                for (int s = 0; s <= segments; s++)
                {
                    float a = Mathf.PI * 2f * s / segments;
                    float c = Mathf.Cos(a); float sn = Mathf.Sin(a);
                    Vector2 p = profile[r];
                    vertices.Add(new Vector3(p.x * c, p.y, p.x * sn));
                    normals.Add(new Vector3(normal2.x * c, normal2.y, normal2.x * sn));
                }
            }
            var triangles = new List<int>(segments * (rings - 1) * 6);
            for (int r = 0; r < rings - 1; r++)
            {
                for (int s = 0; s < segments; s++)
                {
                    int a = r * stride + s; int b = a + 1; int c = a + stride; int d = c + 1;
                    triangles.Add(a); triangles.Add(c); triangles.Add(b);
                    triangles.Add(b); triangles.Add(c); triangles.Add(d);
                }
            }
            return Commit(name, vertices, normals, null, triangles);
        }

        private static Mesh BuildCube()
        {
            const float h = 0.5f;
            Vector3[] n = { Vector3.left, Vector3.right, Vector3.down, Vector3.up, Vector3.back, Vector3.forward };
            Vector3[,] axes = { { Vector3.back, Vector3.down }, { Vector3.forward, Vector3.down }, { Vector3.left, Vector3.back }, { Vector3.right, Vector3.back }, { Vector3.left, Vector3.up }, { Vector3.right, Vector3.up } };
            var v = new List<Vector3>(); var normals = new List<Vector3>(); var t = new List<int>();
            for (int f = 0; f < 6; f++)
            {
                Vector3 normal = n[f]; Vector3 u = axes[f, 0] * h; Vector3 w = axes[f, 1] * h;
                int b = v.Count;
                v.Add(normal * h - u - w); v.Add(normal * h + u - w); v.Add(normal * h + u + w); v.Add(normal * h - u + w);
                for (int i = 0; i < 4; i++) { normals.Add(normal); }
                t.Add(b); t.Add(b + 1); t.Add(b + 2); t.Add(b); t.Add(b + 2); t.Add(b + 3);
            }
            return Commit("CleanCube", v, normals, null, t);
        }

        private static Mesh BuildFlame(bool cool)
        {
            var v = new List<Vector3>(); var c = new List<Color>(); var t = new List<int>();
            const int Seg = 20;
            float[] rings = { -1f, -0.90f, -0.72f, -0.48f, -0.14f, 0.24f, 0.60f, 0.86f, 1f };
            float[] radii = { 0.02f, 0.23f, 0.36f, 0.47f, 0.45f, 0.37f, 0.32f, 0.30f, 0.29f };
            Color[] warm = { new Color(1f, 0.35f, 0.10f, 0f), new Color(1f, 0.37f, 0.10f, 0.50f), new Color(1f, 0.48f, 0.13f, 0.88f), new Color(1f, 0.64f, 0.20f, 0.96f), new Color(1f, 0.80f, 0.40f, 0.97f), new Color(1f, 0.92f, 0.66f, 0.98f), new Color(1f, 0.97f, 0.83f, 1f), new Color(1f, 0.98f, 0.88f, 1f), new Color(1f, 0.98f, 0.88f, 1f) };
            Color[] blue = { new Color(0.23f, 0.34f, 1f, 0f), new Color(0.28f, 0.42f, 1f, 0.52f), new Color(0.35f, 0.53f, 1f, 0.86f), new Color(0.50f, 0.70f, 1f, 0.95f), new Color(0.72f, 0.86f, 1f, 0.97f), new Color(0.89f, 0.95f, 1f, 0.98f), new Color(0.96f, 0.985f, 1f, 1f), new Color(0.98f, 0.995f, 1f, 1f), new Color(0.98f, 0.995f, 1f, 1f) };
            Color[] outer = cool ? blue : warm;
            AddShell(v, c, t, rings, radii, outer, Seg);
            float[] innerY = { -0.92f, -0.76f, -0.52f, -0.22f, 0.20f, 0.62f, 0.95f };
            float[] innerR = { 0.015f, 0.13f, 0.21f, 0.235f, 0.22f, 0.19f, 0.16f };
            Color[] inner = cool ? new[] { new Color(0.9f, 0.95f, 1f, 0f), new Color(0.88f, 0.94f, 1f, 0.55f), new Color(0.94f, 0.97f, 1f, 0.94f), new Color(0.98f, 0.995f, 1f, 1f), new Color(0.98f, 0.995f, 1f, 1f), new Color(0.97f, 0.99f, 1f, 0.96f), new Color(0.95f, 0.98f, 1f, 0.9f) }
                : new[] { new Color(1f, 0.92f, 0.6f, 0f), new Color(1f, 0.94f, 0.65f, 0.55f), new Color(1f, 0.97f, 0.78f, 0.94f), new Color(1f, 0.985f, 0.88f, 1f), new Color(1f, 0.985f, 0.90f, 1f), new Color(1f, 0.975f, 0.82f, 0.96f), new Color(1f, 0.96f, 0.78f, 0.9f) };
            AddShell(v, c, t, innerY, innerR, inner, Seg);
            return Commit(cool ? "CleanPlumeBlue" : "CleanPlumeWarm", v, null, c, t);
        }

        private static void AddShell(List<Vector3> v, List<Color> c, List<int> t, float[] y, float[] r, Color[] col, int segments)
        {
            int start = v.Count; int stride = segments + 1;
            for (int i = 0; i < y.Length; i++)
            {
                for (int s = 0; s <= segments; s++)
                {
                    float a = Mathf.PI * 2f * s / segments;
                    v.Add(new Vector3(r[i] * Mathf.Cos(a), y[i], r[i] * Mathf.Sin(a)));
                    c.Add(col[i]);
                }
            }
            for (int i = 0; i < y.Length - 1; i++)
            {
                for (int s = 0; s < segments; s++)
                {
                    int a = start + i * stride + s; int b = a + 1; int d = a + stride; int e = d + 1;
                    t.Add(a); t.Add(d); t.Add(b); t.Add(b); t.Add(d); t.Add(e);
                }
            }
        }

        private static Mesh Commit(string name, List<Vector3> v, List<Vector3> n, List<Color> colors, List<int> triangles)
        {
            var mesh = new Mesh { name = name };
            if (v.Count > 65000) { mesh.indexFormat = IndexFormat.UInt32; }
            mesh.SetVertices(v);
            if (n != null && n.Count == v.Count) { mesh.SetNormals(n); }
            if (colors != null && colors.Count == v.Count) { mesh.SetColors(colors); }
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(false);
            return mesh;
        }
    }

    /// <summary>Construction-only batcher. Every static colour family becomes one mesh / draw.</summary>
    public sealed class CleanMeshBatch
    {
        private readonly List<Vector3> _vertices = new List<Vector3>();
        private readonly List<Vector3> _normals = new List<Vector3>();
        private readonly List<Color> _colors = new List<Color>();
        private readonly List<int> _triangles = new List<int>();
        private readonly bool _paint;

        public CleanMeshBatch(bool paint) { _paint = paint; }
        public int TriangleCount { get { return _triangles.Count / 3; } }
        public void Clear() { _vertices.Clear(); _normals.Clear(); _colors.Clear(); _triangles.Clear(); }

        /// <summary>Uploads the current construction buffer, optionally recycling a pooled mesh.</summary>
        public void Upload(Mesh mesh)
        {
            if (mesh == null) { throw new ArgumentNullException(nameof(mesh)); }
            mesh.Clear();
            mesh.indexFormat = _vertices.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16;
            mesh.SetVertices(_vertices);
            if (!_paint) { mesh.SetNormals(_normals); }
            if (_paint) { mesh.SetColors(_colors); }
            mesh.SetTriangles(_triangles, 0);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(false);
        }

        public void Append(Mesh mesh, Vector3 position, Vector3 size, Color? paint = null, float tiltDegrees = 0f)
        {
            Vector3[] mv = mesh.vertices; Vector3[] mn = mesh.normals;
            Matrix4x4 matrix = Matrix4x4.TRS(position, Quaternion.Euler(0f, 0f, tiltDegrees), size);
            Matrix4x4 normalMatrix = Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0f, 0f, tiltDegrees), new Vector3(1f / Mathf.Max(Mathf.Abs(size.x), 1e-5f), 1f / Mathf.Max(Mathf.Abs(size.y), 1e-5f), 1f / Mathf.Max(Mathf.Abs(size.z), 1e-5f)));
            Color color = paint ?? Color.white;
            int start = _vertices.Count;
            for (int i = 0; i < mv.Length; i++)
            {
                _vertices.Add(matrix.MultiplyPoint3x4(mv[i]));
                Vector3 normal = mn.Length == mv.Length ? normalMatrix.MultiplyVector(mn[i]).normalized : Vector3.back;
                _normals.Add(normal);
                _colors.Add(color);
            }
            int[] mt = mesh.triangles;
            for (int i = 0; i < mt.Length; i++) { _triangles.Add(start + mt[i]); }
        }

        public void Ellipsoid(Vector3 center, Vector3 radii, Color? paint = null, float tiltDegrees = 0f)
        {
            Append(CleanMeshes.Sphere, center, radii * 2f, paint, tiltDegrees);
        }

        public void Cylinder(Vector3 center, float radius, float halfHeight, Mesh shape = null, Color? paint = null, float tiltDegrees = 0f)
        {
            Append(shape ?? CleanMeshes.Cylinder, center, new Vector3(radius * 2f, halfHeight, radius * 2f), paint, tiltDegrees);
        }

        public void Cube(Vector3 center, Vector3 size, Color? paint = null, float tiltDegrees = 0f)
        {
            Append(CleanMeshes.Cube, center, size, paint, tiltDegrees);
        }

        /// <summary>Extruded rounded rectangle in the camera-facing XY plane; soft 3D sides.</summary>
        public void RoundedRect(Vector3 center, float width, float height, float depth, float radius, Color? paint = null, int arcSegments = 4)
        {
            float hx = width * 0.5f; float hy = height * 0.5f;
            float r = Mathf.Clamp(radius, 0.001f, Mathf.Min(hx, hy));
            Color color = paint ?? Color.white;
            var outline = new List<Vector3>(); var normals = new List<Vector3>();
            Vector2[] cc = { new Vector2(-hx + r, -hy + r), new Vector2(hx - r, -hy + r), new Vector2(hx - r, hy - r), new Vector2(-hx + r, hy - r) };
            float[] start = { 180f, 270f, 0f, 90f };
            for (int corner = 0; corner < 4; corner++)
            {
                for (int s = 0; s <= arcSegments; s++)
                {
                    float a = (start[corner] + 90f * s / arcSegments) * Mathf.Deg2Rad;
                    Vector3 n = new Vector3(Mathf.Cos(a), Mathf.Sin(a), 0f);
                    outline.Add(new Vector3(cc[corner].x + r * n.x, cc[corner].y + r * n.y, 0f)); normals.Add(n);
                }
            }
            float zFront = center.z - depth * 0.5f; float zBack = center.z + depth * 0.5f;
            int startIndex = _vertices.Count;
            // Front face: a convex fan around the centre.
            _vertices.Add(new Vector3(center.x, center.y, zFront)); _normals.Add(Vector3.back); _colors.Add(color);
            for (int i = 0; i < outline.Count; i++)
            {
                _vertices.Add(new Vector3(center.x + outline[i].x, center.y + outline[i].y, zFront)); _normals.Add(Vector3.back); _colors.Add(color);
            }
            for (int i = 0; i < outline.Count; i++)
            {
                _triangles.Add(startIndex); _triangles.Add(startIndex + 1 + (i + 1) % outline.Count); _triangles.Add(startIndex + 1 + i);
            }
            // Rolling sides use radial normals so the upper corners catch sky fill and the rim catches sunlight.
            int sideStart = _vertices.Count;
            for (int i = 0; i < outline.Count; i++)
            {
                Vector3 p = outline[i]; Vector3 n = normals[i];
                _vertices.Add(new Vector3(center.x + p.x, center.y + p.y, zFront)); _normals.Add(n); _colors.Add(color);
                _vertices.Add(new Vector3(center.x + p.x, center.y + p.y, zBack)); _normals.Add(n); _colors.Add(color);
            }
            for (int i = 0; i < outline.Count; i++)
            {
                int a = sideStart + i * 2; int b = sideStart + ((i + 1) % outline.Count) * 2;
                _triangles.Add(a); _triangles.Add(a + 1); _triangles.Add(b); _triangles.Add(b); _triangles.Add(a + 1); _triangles.Add(b + 1);
            }
        }

        /// <summary>Camera-facing airbrushed radial glow. Vertex alpha gives a true soft edge without textures.</summary>
        public void SoftDisc(Vector2 center, Vector2 radii, float z, Color inner, Color outer, float rotationDegrees = 0f, int segments = 28)
        {
            float rot = rotationDegrees * Mathf.Deg2Rad; float cs = Mathf.Cos(rot); float sn = Mathf.Sin(rot);
            int start = _vertices.Count;
            _vertices.Add(new Vector3(center.x, center.y, z)); _normals.Add(Vector3.back); _colors.Add(inner);
            for (int i = 0; i < segments; i++)
            {
                float a = Mathf.PI * 2f * i / segments; float x = Mathf.Cos(a) * radii.x; float y = Mathf.Sin(a) * radii.y;
                _vertices.Add(new Vector3(center.x + x * cs - y * sn, center.y + x * sn + y * cs, z)); _normals.Add(Vector3.back); _colors.Add(outer);
            }
            for (int i = 0; i < segments; i++) { _triangles.Add(start); _triangles.Add(start + 1 + i); _triangles.Add(start + 1 + (i + 1) % segments); }
        }

        public void GradientRect(float xMin, float xMax, float yMin, float yMax, float z, Color bottom, Color top)
        {
            int start = _vertices.Count;
            _vertices.Add(new Vector3(xMin, yMin, z)); _vertices.Add(new Vector3(xMax, yMin, z)); _vertices.Add(new Vector3(xMax, yMax, z)); _vertices.Add(new Vector3(xMin, yMax, z));
            _normals.Add(Vector3.back); _normals.Add(Vector3.back); _normals.Add(Vector3.back); _normals.Add(Vector3.back);
            _colors.Add(bottom); _colors.Add(bottom); _colors.Add(top); _colors.Add(top);
            _triangles.Add(start); _triangles.Add(start + 1); _triangles.Add(start + 2); _triangles.Add(start); _triangles.Add(start + 2); _triangles.Add(start + 3);
        }

        public MeshRenderer Commit(Transform parent, string name, Material material)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = Vector3.zero; go.transform.localRotation = Quaternion.identity; go.transform.localScale = Vector3.one;
            var mesh = new Mesh { name = "CleanArt_" + name };
            Upload(mesh);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            MeshRenderer renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off; renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off; renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion; renderer.allowOcclusionWhenDynamic = false;
            return renderer;
        }
    }
}
