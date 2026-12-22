using System;
using NUnit.Framework;
using Starbase.Platform;
using UnityEngine;

namespace Starbase.Tests.EditMode
{
    public sealed class EmbeddedConfigAssetServiceTests
    {
        private static readonly string[] BootNames = { "rockets", "facilities", "milestones", "pipeline", "presentation", "astronauts", "contracts" };

        [Test]
        public void Initialize_IsSynchronousAndLoadsEveryEmbeddedBootDocument()
        {
            var service = new EmbeddedConfigAssetService(YooAssetRuntime.PackageName);
            AssetOperationResult result = default(AssetOperationResult);
            service.Initialize(outcome => result = outcome);
            Assert.That(result.Succeeded, Is.True);
            Assert.That(service.IsInitialized, Is.True);
            foreach (string name in BootNames)
            {
                IAssetHandle handle = service.LoadAssetAsync<TextAsset>(name);
                Assert.That(handle.IsDone && handle.IsValid && handle.Progress == 1f, name);
                TextAsset document = handle.GetAssetObject<TextAsset>();
                Assert.That(document, Is.Not.Null, name);
                Assert.That(document.text, Does.StartWith("{"), name);
                handle.Release();
                Assert.That(handle.IsValid, Is.False, name);
                Assert.That(handle.AssetObject, Is.Null, name);
            }
        }

        [Test]
        public void Load_RejectsCallsBeforeInitializeMissingLocationAndWrongType()
        {
            var service = new EmbeddedConfigAssetService("Spaceport");
            Assert.Throws<InvalidOperationException>(() => service.LoadAssetAsync<TextAsset>("rockets"));
            service.Initialize(null);
            Assert.Throws<InvalidOperationException>(() => service.LoadAssetAsync<TextAsset>("not-a-config"));
            Assert.Throws<ArgumentException>(() => service.LoadAssetAsync<TextAsset>(" "));
            Assert.Throws<InvalidCastException>(() => service.LoadAssetAsync<Texture2D>("rockets"));
            AssetOperationResult unloaded = default(AssetOperationResult);
            service.UnloadUnusedAssets(outcome => unloaded = outcome);
            Assert.That(unloaded.Succeeded, Is.True);
        }
    }
}
