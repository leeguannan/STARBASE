using System;
using System.IO;
using NUnit.Framework;
using Starbase.EditorTools;

namespace Starbase.Tests.Editor
{
    public sealed class WeChatExportFinalizerTests
    {
        [Test]
        public void FinalizeExport_RewritesMistypedProjectAndPreservesOtherFields()
        {
            string root = Path.Combine(Path.GetTempPath(), "starbase-wx-finalizer-" + Guid.NewGuid().ToString("N"));
            string directory = Path.Combine(root, "minigame");
            Directory.CreateDirectory(directory);
            string path = Path.Combine(directory, "project.config.json");
            try
            {
                File.WriteAllText(path, "{\n  \"projectname\": \"webgl\",\n  \"compileType\": \"miniprogram\",\n  \"appid\": \"touristappid\"\n}");
                Assert.That(StarbaseWeChatExportFinalizer.FinalizeExport(root), Is.True);
                Assert.That(File.ReadAllText(path), Is.EqualTo("{\n  \"projectname\": \"webgl\",\n  \"compileType\": \"game\",\n  \"appid\": \"touristappid\"\n}"));
                Assert.That(StarbaseWeChatExportFinalizer.FinalizeExport(root), Is.False);
            }
            finally
            {
                if (Directory.Exists(root)) { Directory.Delete(root, true); }
            }
        }

        [Test]
        public void WithGameCompileType_InsertsMissingPropertyAndKeepsJsonValid()
        {
            string original = "{\n  \"appid\": \"\",\n  \"projectname\": \"webgl\"\n}";
            string updated = StarbaseWeChatExportFinalizer.WithGameCompileType(original);
            Assert.That(updated, Does.Contain("\"appid\": \"\","));
            Assert.That(updated, Does.Contain("\"compileType\": \"game\""));
            Assert.That(updated, Does.EndWith("\n}"));
            Assert.That(StarbaseWeChatExportFinalizer.WithGameCompileType("{}"), Is.EqualTo("{\n  \"compileType\": \"game\"\n}"));
        }

        [Test]
        public void FinalizeExport_RejectsMissingOutput()
        {
            string root = Path.Combine(Path.GetTempPath(), "starbase-wx-missing-" + Guid.NewGuid().ToString("N"));
            try
            {
                Assert.Throws<FileNotFoundException>(() => StarbaseWeChatExportFinalizer.FinalizeExport(root));
            }
            finally
            {
                if (Directory.Exists(root)) { Directory.Delete(root, true); }
            }
        }
    }
}
