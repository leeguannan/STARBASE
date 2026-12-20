using System;
using Starbase.Gameplay;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>ASCII-only flight-zone captions for the preallocated TMP text buffers.</summary>
    public static class FlightZoneTelemetry
    {
        public static void WriteToggle(ref FixedTextBuffer destination, StageZone currentZone)
        {
            destination.Clear();
            destination.Append(currentZone == StageZone.Base ? "FLIGHT ZONE" : "BASE");
        }

        public static void WriteReadout(ref FixedTextBuffer destination, StageZone targetZone, double altitudeKm)
        {
            if (double.IsNaN(altitudeKm) || double.IsInfinity(altitudeKm)) { altitudeKm = 0.0; }
            long km = (long)Math.Round(Math.Max(0.0, altitudeKm), MidpointRounding.AwayFromZero);
            destination.Clear();
            if (targetZone == StageZone.Flight)
            {
                destination.Append("FLIGHT ZONE  //  ");
                destination.AppendUnsigned((ulong)km);
                destination.Append(" KM  //  SIM ACTIVE");
            }
            else
            {
                destination.Append("BASE OPERATIONS  //  SIM ACTIVE");
            }
        }

        public static void WriteRoute(ref FixedTextBuffer destination, StageZone currentZone, double progress)
        {
            double clamped = double.IsNaN(progress) || progress < 0.0 ? 0.0 : (progress > 1.0 ? 1.0 : progress);
            destination.Clear();
            destination.Append(currentZone == StageZone.Base ? "RETURNING TO BASE" : "ENTERING FLIGHT ZONE");
            destination.Append("  //  ");
            destination.AppendInt((long)Math.Round(clamped * 100.0));
            destination.Append("%");
        }
    }
}
