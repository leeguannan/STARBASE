namespace Starbase.Platform
{
    /// <summary>Host-neutral outcome of an asynchronous asset-pipeline operation.</summary>
    public readonly struct AssetOperationResult
    {
        private AssetOperationResult(bool succeeded, string error)
        {
            Succeeded = succeeded;
            Error = error ?? "";
        }

        public bool Succeeded { get; }
        public string Error { get; }

        public static AssetOperationResult Success()
        {
            return new AssetOperationResult(true, "");
        }

        public static AssetOperationResult Failure(string error)
        {
            return new AssetOperationResult(false, error);
        }
    }
}
