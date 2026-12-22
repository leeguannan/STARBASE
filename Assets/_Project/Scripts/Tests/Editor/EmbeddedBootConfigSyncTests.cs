using System.IO;
using NUnit.Framework;
using UnityEngine;

namespace Starbase.Tests.Editor
{
    public sealed class EmbeddedBootConfigSyncTests
    {
        [Test]
        public void EveryAuthoredBootDocumentHasAByteIdenticalEmbeddedCopy()
        {
            string root = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string source = Path.Combine(root, "Assets/_Project/Configs");
            string embedded = Path.Combine(root, "Assets/_Project/Resources/Yoo/Boot");
            string[] documents = Directory.GetFiles(source, "*.json", SearchOption.TopDirectoryOnly);
            Assert.That(documents.Length, Is.GreaterThanOrEqualTo(7));
            foreach (string document in documents)
            {
                string copy = Path.Combine(embedded, Path.GetFileName(document));
                Assert.That(File.Exists(copy), Is.True, copy);
                Assert.That(File.ReadAllBytes(copy), Is.EqualTo(File.ReadAllBytes(document)), Path.GetFileName(document));
            }
        }
    }
}
