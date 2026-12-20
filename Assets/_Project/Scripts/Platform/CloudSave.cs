using System;

namespace Starbase.Platform
{
    public enum CloudSaveStatus
    {
        Success = 0,
        Skipped = 1,
        Unavailable = 2,
        Failed = 3
    }

    /// <summary>Outcome of one asynchronous cloud save operation. Callbacks run on the main thread.</summary>
    public struct CloudSaveReceipt
    {
        public CloudSaveStatus Status;
        public string Payload;
        public long TimestampUnixSec;
        public string Error;

        public static CloudSaveReceipt Unavailable()
        {
            return new CloudSaveReceipt { Status = CloudSaveStatus.Unavailable, Payload = "", TimestampUnixSec = 0L, Error = "" };
        }

        public static CloudSaveReceipt Failed(string error)
        {
            return new CloudSaveReceipt { Status = CloudSaveStatus.Failed, Payload = "", TimestampUnixSec = 0L, Error = error ?? "" };
        }

        public static CloudSaveReceipt Success(string payload, long timestampUnixSec)
        {
            return new CloudSaveReceipt { Status = CloudSaveStatus.Success, Payload = payload ?? "", TimestampUnixSec = timestampUnixSec, Error = "" };
        }
    }

    /// <summary>
    /// Optional asynchronous cloud persistence extension. Implementations must never block the
    /// caller; when no cloud environment is wired the host returns null and local storage wins.
    /// </summary>
    public interface ICloudSaveProvider
    {
        bool IsAvailable { get; }

        /// <summary>Uploads a snapshot. <paramref name="onComplete"/> is invoked exactly once for an accepted call.</summary>
        void Upload(string key, string payload, long timestampUnixSec, Action<CloudSaveReceipt> onComplete);

        /// <summary>Downloads the newest remote snapshot. Cancellation is the caller's responsibility.</summary>
        void Download(string key, Action<CloudSaveReceipt> onComplete);
    }
}
