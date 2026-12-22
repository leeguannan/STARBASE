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
                Assert.That(File.ReadAllText(path), Is.EqualTo("{\n  \"projectname\": \"webgl\",\n  \"compileType\": \"game\",\n  \"appid\": \"wxd0a7f1598f38eeaf\"\n}"));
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
        public void WithRequiredIdentity_ReplacesPlaceholderAndInsertsMissingAppId()
        {
            string updated = StarbaseWeChatExportFinalizer.WithRequiredIdentity("{\n  \"appid\": \"\",\n  \"compileType\": \"miniprogram\"\n}");
            Assert.That(updated, Is.EqualTo("{\n  \"appid\": \"wxd0a7f1598f38eeaf\",\n  \"compileType\": \"game\"\n}"));
            string inserted = StarbaseWeChatExportFinalizer.WithRequiredIdentity("{\n  \"projectname\": \"webgl\"\n}");
            Assert.That(inserted, Does.Contain("\"appid\": \"wxd0a7f1598f38eeaf\""));
            Assert.That(inserted, Does.Contain("\"compileType\": \"game\""));
            Assert.That(inserted, Does.EndWith("\n}"));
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
