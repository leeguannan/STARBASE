using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using TMPro;
using UnityEditor;
using UnityEditor.U2D;
using UnityEngine;
using UnityEngine.TextCore.LowLevel;
using UnityEngine.U2D;

namespace Starbase.EditorTools
{
    /// <summary>Authoring-time asset mill for the M6-T2 Chinese UI. Deterministic and safe to re-run.</summary>
    public static class StarbaseM6T2ArtBuilder
    {
        private const string AtlasTexturePath = "Assets/_Project/Resources/UI/StarbaseUiAtlas.png";
        private const string ManifestPath = "Assets/_Project/Resources/UI/StarbaseUiAtlas.json";
        private const string SpriteAtlasPath = "Assets/_Project/Resources/UI/StarbaseUi.spriteatlas";
        private const string HeroPath = "Assets/_Project/Resources/UI/OrbitHero.jpg";
        private const string ChineseFontPath = "Assets/_Project/Resources/Fonts/StarbaseChinese.asset";
        private const string SourceFontPath = "Assets/_Project/Art/Fonts/SourceHanSansCN-Medium.otf";
        [Serializable] private class Slice { public string name; public int x; public int y; public int w; public int h; public int border; }
        [Serializable] private class SliceFile { public Slice[] items; }

        [MenuItem("STARBASE/Release/Build M6-T2 Chinese Font And UI Atlas")]
        public static void BuildAll()
        {
            BuildUiSprites();
            BuildChineseFont();
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
        }
        public static void BuildAllFromCommandLine()
        {
            try { BuildAll(); Debug.Log("[STARBASE-M6T2-ART] PASS atlasSpriteCount=" + SliceCount() + " font=" + ChineseFontPath); }
            catch (Exception e) { Debug.LogError("[STARBASE-M6T2-ART] FAIL " + e); EditorApplication.Exit(1); }
        }
        private static int SliceCount()
        {
            Sprite[] sprites = AssetDatabase.LoadAllAssetsAtPath(AtlasTexturePath).Length > 0 ? Resources.LoadAll<Sprite>("UI/StarbaseUiAtlas") : new Sprite[0];
            return sprites.Length;
        }
        private static void BuildUiSprites()
        {
            string manifest = File.ReadAllText(ManifestPath);
            // JsonUtility has no root-array support; the generator stores a plain array, so wrap it.
            Slice[] slices = ParseSlices(manifest);
            TextureImporter importer = AssetImporter.GetAtPath(AtlasTexturePath) as TextureImporter;
            if (importer == null) { throw new InvalidOperationException("UI atlas texture is missing: " + AtlasTexturePath); }
            importer.textureType = TextureImporterType.Sprite;
            importer.spriteImportMode = SpriteImportMode.Multiple;
            importer.mipmapEnabled = false;
            importer.isReadable = false;
            importer.alphaIsTransparency = true;
            importer.filterMode = FilterMode.Bilinear;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.maxTextureSize = 2048;
            importer.spritePixelsPerUnit = 100f;
            TextureImporterSettings settings = new TextureImporterSettings();
            importer.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            settings.spriteExtrude = 0;
            settings.spriteAlignment = (int)SpriteAlignment.Center;
            importer.SetTextureSettings(settings);
            List<SpriteMetaData> metas = new List<SpriteMetaData>();
            for (int i = 0; i < slices.Length; i++)
            {
                Slice s = slices[i];
                SpriteMetaData m = new SpriteMetaData();
                m.name = s.name; m.rect = new Rect(s.x, s.y, s.w, s.h);
                m.alignment = (int)SpriteAlignment.Center; m.pivot = new Vector2(0.5f, 0.5f);
                float b = s.border;
                m.border = new Vector4(b, b, b, b);
                metas.Add(m);
            }
            importer.spritesheet = metas.ToArray();
            importer.SaveAndReimport();
            Texture2D atlasTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(AtlasTexturePath);
            SpriteAtlas spriteAtlas = AssetDatabase.LoadAssetAtPath<SpriteAtlas>(SpriteAtlasPath);
            if (spriteAtlas == null)
            {
                spriteAtlas = new SpriteAtlas();
                AssetDatabase.CreateAsset(spriteAtlas, SpriteAtlasPath);
            }
            SpriteAtlasExtensions.Remove(spriteAtlas, spriteAtlas.GetPackables());
            SpriteAtlasExtensions.Add(spriteAtlas, new UnityEngine.Object[] { atlasTexture });
            SpriteAtlasPackingSettings packing = spriteAtlas.GetPackingSettings();
            packing.enableRotation = false; packing.enableTightPacking = false; packing.padding = 4; packing.enableAlphaDilation = false;
            spriteAtlas.SetPackingSettings(packing);
            EditorUtility.SetDirty(spriteAtlas);
            AssetDatabase.SaveAssets();
            AssetDatabase.ImportAsset(SpriteAtlasPath, ImportAssetOptions.ForceUpdate);
            TextureImporter hero = AssetImporter.GetAtPath(HeroPath) as TextureImporter;
            if (hero != null)
            {
                hero.textureType = TextureImporterType.Sprite; hero.spriteImportMode = SpriteImportMode.Single;
                hero.mipmapEnabled = false; hero.isReadable = false; hero.maxTextureSize = 1024;
                hero.textureCompression = TextureImporterCompression.Uncompressed; hero.SaveAndReimport();
            }
            Debug.Log("[STARBASE-M6T2-ART] UI sprites configured count=" + metas.Count);
        }
        private static Slice[] ParseSlices(string json)
        {
            // Tiny field reader for the generated manifest; avoids adding a runtime serializer dependency.
            List<Slice> result = new List<Slice>();
            int i = 0;
            while ((i = json.IndexOf('{', i)) >= 0)
            {
                int end = json.IndexOf('}', i); if (end < 0) break;
                string body = json.Substring(i + 1, end - i - 1);
                Slice s = new Slice();
                s.name = Field(body, "name"); s.x = IntField(body, "x"); s.y = IntField(body, "y"); s.w = IntField(body, "w"); s.h = IntField(body, "h"); s.border = IntField(body, "border");
                result.Add(s); i = end + 1;
            }
            return result.ToArray();
        }
        private static string Field(string body, string key)
        {
            string token = "\"" + key + "\": \""; int p = body.IndexOf(token, StringComparison.Ordinal); if (p < 0) return "";
            p += token.Length; int e = body.IndexOf('"', p); return body.Substring(p, e - p);
        }
        private static int IntField(string body, string key)
        {
            string token = "\"" + key + "\": "; int p = body.IndexOf(token, StringComparison.Ordinal); if (p < 0) return 0;
            p += token.Length; int e = p; while (e < body.Length && char.IsDigit(body[e])) e++;
            return int.Parse(body.Substring(p, e - p));
        }
        private static string CollectCharacters()
        {
            SortedSet<char> set = new SortedSet<char>();
            for (char c = (char)32; c < (char)127; c++) { set.Add(c); }
            string fixedSymbols = "，。！？：；、（）【】《》“”‘’·—…％℃×÷±→←↑↓▲▼●○◆◇■□★☆✓＋－￥•∨";
            for (int i = 0; i < fixedSymbols.Length; i++) { set.Add(fixedSymbols[i]); }
            string[] roots = { "Assets/_Project/Scripts/Presentation", "Assets/_Project/Scripts/Editor", "Assets/_Project/Configs", "Assets/_Project/Resources/Blueprint", "Assets/_Project/Resources/UI" };
            foreach (string root in roots)
            {
                if (!Directory.Exists(root)) { continue; }
                foreach (string path in Directory.GetFiles(root, "*.*", SearchOption.AllDirectories))
                {
                    if (!path.EndsWith(".cs", StringComparison.Ordinal) && !path.EndsWith(".json", StringComparison.Ordinal)) { continue; }
                    string text = File.ReadAllText(path, Encoding.UTF8);
                    for (int i = 0; i < text.Length; i++) { char c = text[i]; if (c >= 0x2000 && c != '\uFEFF') { set.Add(c); } }
                }
            }
            StringBuilder b = new StringBuilder(set.Count);
            foreach (char c in set) { b.Append(c); }
            return b.ToString();
        }
        private static void BuildChineseFont()
        {
            string chars = CollectCharacters();
            Font osFont = AssetDatabase.LoadAssetAtPath<Font>(SourceFontPath);
            if (osFont == null) { throw new InvalidOperationException("Bundled Chinese source font is unavailable: " + SourceFontPath); }
            TMP_FontAsset font = TMP_FontAsset.CreateFontAsset(osFont, 72, 6, GlyphRenderMode.SDFAA, 2048, 2048, AtlasPopulationMode.Dynamic, true);
            if (font == null) { throw new InvalidOperationException("TMP could not allocate the Chinese SDF atlas."); }
            font.name = "StarbaseChinese";
            string missing;
            bool all = font.TryAddCharacters(chars, out missing);
            Debug.Log("[STARBASE-M6T2-ART] Chinese glyph bake requested=" + chars.Length + " complete=" + all + " missing=" + (missing ?? "") + " atlases=" + font.atlasTextures.Length);
            if (!all) { throw new InvalidOperationException("Chinese SDF font missing glyphs: " + missing); }
            font.atlasPopulationMode = AtlasPopulationMode.Static;
            TMP_FontAsset old = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(ChineseFontPath);
            if (old != null) { AssetDatabase.DeleteAsset(ChineseFontPath); }
            AssetDatabase.CreateAsset(font, ChineseFontPath);
            for (int i = 0; i < font.atlasTextures.Length; i++)
            {
                Texture2D tex = font.atlasTextures[i]; if (tex == null) continue;
                tex.name = "StarbaseChinese Atlas " + i;
                AssetDatabase.AddObjectToAsset(tex, font);
            }
            Material mat = font.material;
            if (mat != null) { mat.name = "StarbaseChinese Material"; AssetDatabase.AddObjectToAsset(mat, font); }
            EditorUtility.SetDirty(font);
            AssetDatabase.SaveAssets();
            AssetDatabase.ImportAsset(ChineseFontPath, ImportAssetOptions.ForceUpdate);
            TMP_FontAsset check = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(ChineseFontPath);
            if (check == null || check.atlasTextures.Length == 0 || check.atlasTextures[0] == null) { throw new InvalidOperationException("Chinese SDF font failed to persist its atlas."); }
            Debug.Log("[STARBASE-M6T2-ART] Chinese SDF baked glyphs=" + check.characterTable.Count + " atlas=" + check.atlasTextures[0].width + "x" + check.atlasTextures[0].height + " format=" + check.atlasTextures[0].format + " mode=" + check.atlasPopulationMode);
        }
    }
}
