using System;
using UnityEngine;

namespace Starbase.Presentation.Audio
{
    /// <summary>
    /// Small, deterministic synthesizer for terminal cues. Every PCM buffer is prepared once during startup;
    /// no audio files, decoders or streaming assets are needed at runtime.
    /// </summary>
    public sealed class StarbaseAudioEngine : IDisposable
    {
        public const int SampleRate = 44100;
        public const int PayoutStageCount = 5;
        private const float MasterLevel = 0.62f;

        private GameObject _root;
        private AudioSource _source;
        private AudioSource _bgmSource;
        private AudioClip _bgm;
        private AudioClip _click;
        private AudioClip _upgrade;
        private AudioClip _ignition;
        private AudioClip _milestone;
        private AudioClip[] _payout;
        private bool _disposed;
        private bool _appPaused;
        private bool _userGestureSeen;
        public const float BgmLevel = 0.22f;

        public bool IsInitialized { get { return _root != null && _source != null; } }
        public bool IsMuted { get; private set; }
        public bool IsBgmMuted { get; private set; }
        public bool IsBgmPlaying { get { return _bgmSource != null && _bgmSource.isPlaying; } }
        public AudioClip BgmClip { get { return _bgm; } }
        public float DurationBgm { get { return _bgm != null ? _bgm.length : 0f; } }
        public int BgmStartCount { get; private set; }
        public float DurationClick { get { return _click != null ? _click.length : 0f; } }
        public float DurationUpgrade { get { return _upgrade != null ? _upgrade.length : 0f; } }
        public float DurationIgnition { get { return _ignition != null ? _ignition.length : 0f; } }
        public float DurationMilestone { get { return _milestone != null ? _milestone.length : 0f; } }
        public float DurationPayoutStage { get { return _payout != null && _payout[0] != null ? _payout[0].length : 0f; } }
        public int PlayedCueCount { get; private set; }

        public StarbaseAudioEngine(Transform parent)
        {
            _root = new GameObject("StarbaseProceduralAudio");
            if (parent != null) { _root.transform.SetParent(parent, false); }
            _source = _root.AddComponent<AudioSource>();
            _source.playOnAwake = false;
            _source.loop = false;
            _source.spatialBlend = 0f;
            _source.volume = MasterLevel;
            _source.pitch = 1f;
            _source.priority = 64;
            _source.reverbZoneMix = 0f;
            _source.dopplerLevel = 0f;
            _source.ignoreListenerPause = true;
            _bgmSource = _root.AddComponent<AudioSource>();
            _bgmSource.playOnAwake = false;
            _bgmSource.loop = true;
            _bgmSource.spatialBlend = 0f;
            _bgmSource.volume = BgmLevel;
            _bgmSource.pitch = 1f;
            _bgmSource.priority = 128;
            _bgmSource.reverbZoneMix = 0f;
            _bgmSource.dopplerLevel = 0f;
            _bgmSource.ignoreListenerPause = true;
            _bgm = BakeStereo("DeepSpaceLoop", BuildBgm());
            _bgmSource.clip = _bgm;
            _click = Bake("UiClick", BuildClick());
            _upgrade = Bake("UpgradeConfirmed", BuildUpgrade());
            _ignition = Bake("IgnitionRumble", BuildIgnition());
            _milestone = Bake("MilestoneChord", BuildMilestone());
            float[] ladder = { 880f, 1108.73f, 1318.51f, 1479.98f, 1760f };
            _payout = new AudioClip[PayoutStageCount];
            for (int i = 0; i < PayoutStageCount; i++) { _payout[i] = Bake("PayoutPulse" + (i + 1), BuildPayoutPulse(ladder[i])); }
        }

        public void PlayClick() { NotifyUserGesture(); Play(_click); }
        public void PlayUpgrade() { Play(_upgrade); }
        public void PlayIgnition() { Play(_ignition); }
        public void PlayMilestone() { Play(_milestone); }
        public void PlayPayout(int stageIndex)
        {
            if (_payout == null) { return; }
            int index = stageIndex < 0 ? 0 : (stageIndex >= _payout.Length ? _payout.Length - 1 : stageIndex);
            Play(_payout[index]);
        }

        public void SetMuted(bool muted)
        {
            IsMuted = muted;
            if (_source != null) { _source.mute = muted; }
        }

        /// <summary>Independent persisted BGM channel. Does not affect one-shot flight or UI cues.</summary>
        public void SetBgmMuted(bool muted)
        {
            IsBgmMuted = muted;
            if (_bgmSource == null) { return; }
            _bgmSource.mute = muted;
            if (muted) { _bgmSource.Pause(); }
            else if (!_disposed && !_appPaused && _userGestureSeen) { StartBgmInternal(); }
        }

        public void SetSfxMuted(bool muted) { SetMuted(muted); }

        /// <summary>Called synchronously by the first touch/click. WebAudio is unlocked inside this gesture.</summary>
        public void NotifyUserGesture()
        {
            _userGestureSeen = true;
            if (!_disposed && !IsBgmMuted && !_appPaused) { StartBgmInternal(); }
        }

        private void StartBgmInternal()
        {
            if (_disposed || _bgmSource == null || _bgm == null || IsBgmMuted || _appPaused) { return; }
            if (!_bgmSource.isPlaying)
            {
                _bgmSource.clip = _bgm;
                _bgmSource.loop = true;
                _bgmSource.volume = BgmLevel;
                _bgmSource.Play();
                BgmStartCount++;
            }
        }

        /// <summary>Lifecycle hook for WeChat hide/show; suspends BGM and foreground cues without losing preferences.</summary>
        public void SetAppPaused(bool paused)
        {
            _appPaused = paused;
            if (_bgmSource == null) { return; }
            if (paused) { _bgmSource.Pause(); }
            else if (!IsBgmMuted && _userGestureSeen) { StartBgmInternal(); }
        }

        private void Play(AudioClip clip)
        {
            if (_disposed || IsMuted || _source == null || clip == null) { return; }
            _source.PlayOneShot(clip, MasterLevel);
            PlayedCueCount++;
        }

        private static AudioClip Bake(string name, float[] pcm)
        {
            AudioClip clip = AudioClip.Create(name, pcm.Length, 1, SampleRate, false);
            clip.SetData(pcm, 0);
            return clip;
        }

        private static AudioClip BakeStereo(string name, float[] interleaved)
        {
            int frames = Math.Max(1, interleaved.Length / 2);
            AudioClip clip = AudioClip.Create(name, frames, 2, SampleRate, false);
            clip.SetData(interleaved, 0);
            return clip;
        }

        /// <summary>
        /// 16 second warm Am9 pad plus slow D-major-pentatonic glass bells. All oscillators and LFOs
        /// complete an integer number of cycles, so the last sample joins the first without a click.
        /// </summary>
        private static float[] BuildBgm()
        {
            const float seconds = 16f;
            int frames = (int)(SampleRate * seconds);
            float[] pcm = new float[frames * 2];
            float[] chord = { 55f, 82.4069f, 110f, 164.8138f, 196f, 246.9417f, 261.6256f };
            float[] gain = { 0.25f, 0.16f, 0.19f, 0.105f, 0.085f, 0.065f, 0.045f };
            float[] bells = { 659.2551f, 739.9888f, 880f, 987.7666f, 1174.659f, 1318.51f };
            int[] starts = { 0, 2, 4, 6, 8, 10, 12, 14 };
            int[] notes = { 2, 4, 1, 5, 3, 2, 0, 4 };
            for (int ch = 0; ch < 2; ch++)
            {
                float detune = ch == 0 ? 0.997f : 1.003f;
                for (int i = 0; i < frames; i++)
                {
                    double t = (double)i / SampleRate;
                    double pad = 0.0;
                    for (int v = 0; v < chord.Length; v++)
                    {
                        double f = Math.Round(chord[v] * detune * seconds) / seconds;
                        double phase = 2.0 * Math.PI * f * t + v * 0.37 + ch * 0.61;
                        double drift = 1.0 + 0.22 * Math.Sin(2.0 * Math.PI * (1.0 / seconds) * t + v * 0.83);
                        pad += gain[v] * drift * (Math.Sin(phase) + 0.24 * Math.Sin(2.0 * phase) + 0.09 * Math.Sin(3.0 * phase));
                    }
                    double bell = 0.0;
                    for (int k = 0; k < starts.Length; k++)
                    {
                        double local = t - starts[k];
                        if (local < 0.0 || local > 3.4) { continue; }
                        double env = (1.0 - Math.Exp(-local * 14.0)) * Math.Exp(-local * 1.45);
                        double f = Math.Round(bells[notes[k]] * seconds) / seconds;
                        double phase = 2.0 * Math.PI * f * local + (ch == 0 ? 0.0 : 0.28);
                        bell += env * 0.062 * (Math.Sin(phase) + 0.22 * Math.Sin(2.004 * phase) * Math.Exp(-local * 2.0));
                    }
                    double shimmer = 0.006 * Math.Sin(2.0 * Math.PI * (3.0 / seconds) * t + ch) * (0.5 + 0.5 * Math.Sin(2.0 * Math.PI * (5.0 / seconds) * t));
                    float sample = (float)(pad * 0.34 + bell + shimmer);
                    sample = (float)Math.Tanh(sample * 1.15) * 0.72f;
                    pcm[i * 2 + ch] = sample;
                }
            }
            return pcm;
        }

        private static float[] Buffer(float seconds)
        {
            return new float[Math.Max(1, (int)Math.Round(seconds * SampleRate))];
        }

        private static float FadeEdges(float value, int i, int count, int attack, int release)
        {
            if (i < attack) { value *= (float)i / attack; }
            int tail = count - 1 - i;
            if (tail < release) { value *= (float)tail / release; }
            return value;
        }

        private static float[] BuildClick()
        {
            int n = (int)(0.085f * SampleRate);
            float[] data = new float[n];
            uint rng = 0x51A7C0DEu;
            float phase = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / SampleRate;
                float freq = 1480f + 1900f * (float)Math.Exp(-t * 105f);
                phase += 2f * (float)Math.PI * freq / SampleRate;
                rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
                float noise = ((rng & 0xFFFF) / 32768f - 1f) * (float)Math.Exp(-t * 190f);
                float tone = (float)Math.Sin(phase) + 0.22f * (float)Math.Sin(phase * 2f);
                data[i] = FadeEdges((tone * 0.62f + noise * 0.24f) * (float)Math.Exp(-t * 49f), i, n, 18, 96) * 0.82f;
            }
            return data;
        }

        private static float[] BuildUpgrade()
        {
            float[] data = Buffer(0.56f);
            float[] notes = { 659.25f, 987.77f, 1318.51f };
            float[] starts = { 0f, 0.095f, 0.19f };
            float[] gains = { 0.40f, 0.38f, 0.30f };
            for (int v = 0; v < notes.Length; v++)
            {
                int begin = (int)(starts[v] * SampleRate);
                for (int i = begin; i < data.Length; i++)
                {
                    float t = (float)(i - begin) / SampleRate;
                    float attack = 1f - (float)Math.Exp(-t * 520f);
                    float env = attack * (float)Math.Exp(-t * 9.2f);
                    double w = 2.0 * Math.PI * notes[v] * t;
                    float bell = (float)(Math.Sin(w) + 0.32 * Math.Sin(w * 2.004) * Math.Exp(-t * 8.0) + 0.13 * Math.Sin(w * 3.01) * Math.Exp(-t * 13.0));
                    data[i] += bell * env * gains[v];
                }
            }
            return Normalize(data, 0.86f, 64);
        }

        private static float[] BuildPayoutPulse(float frequency)
        {
            float[] data = Buffer(0.30f);
            for (int i = 0; i < data.Length; i++)
            {
                float t = (float)i / SampleRate;
                float attack = 1f - (float)Math.Exp(-t * 420f);
                float env = attack * (float)Math.Exp(-t * 15.5f);
                double w = 2.0 * Math.PI * frequency * t;
                float pulse = (float)(Math.Sin(w) + 0.36 * Math.Sin(w * 2.0) + 0.14 * Math.Sin(w * 3.0));
                float spark = (float)Math.Sin(2.0 * Math.PI * frequency * 2.0 * t) * (float)Math.Exp(-t * 48f) * 0.22f;
                data[i] = (pulse * env + spark) * 0.54f;
            }
            return Normalize(data, 0.82f, 96);
        }

        private static float[] BuildIgnition()
        {
            float[] data = Buffer(2.85f);
            uint rng = 0x0B51D0E5u;
            float low = 0f, low2 = 0f, bright = 0f;
            for (int i = 0; i < data.Length; i++)
            {
                float t = (float)i / SampleRate;
                rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
                float white = (rng & 0xFFFFFF) / 8388608f - 1f;
                low += (white - low) * 0.028f;
                low2 += (low - low2) * 0.075f;
                bright += (white - bright) * 0.34f;
                float flutter = 1f + 0.12f * (float)Math.Sin(2.0 * Math.PI * 23.0 * t) + 0.05f * (float)Math.Sin(2.0 * Math.PI * 7.3 * t);
                float sub = (float)Math.Sin(2.0 * Math.PI * (47f * t + 0.9f * (1f - (float)Math.Exp(-t * 3f))));
                float engine = (float)Math.Sin(2.0 * Math.PI * 71f * t + 0.8f * (float)Math.Sin(2.0 * Math.PI * 3.1 * t));
                float rise = 1f - (float)Math.Exp(-t * 10f);
                float envelope = rise * (float)Math.Exp(-t * 1.12f);
                float crackle = bright * (0.22f + 0.78f * (float)Math.Exp(-t * 2.2f));
                data[i] = (low2 * 7.8f + low * 1.35f + sub * 0.19f + engine * 0.11f + crackle * 0.17f) * flutter * envelope * 0.46f;
            }
            return Normalize(data, 0.88f, 256);
        }

        private static float[] BuildMilestone()
        {
            float[] data = Buffer(1.8f);
            float[] notes = { 261.63f, 329.63f, 392f, 523.25f, 659.25f, 783.99f };
            float[] starts = { 0f, 0.07f, 0.14f, 0.21f, 0.30f, 0.39f };
            float[] gains = { 0.26f, 0.24f, 0.23f, 0.24f, 0.18f, 0.16f };
            for (int v = 0; v < notes.Length; v++)
            {
                int begin = (int)(starts[v] * SampleRate);
                for (int i = begin; i < data.Length; i++)
                {
                    float t = (float)(i - begin) / SampleRate;
                    float attack = 1f - (float)Math.Exp(-t * 130f);
                    float env = attack * (float)Math.Exp(-t * (v < 3 ? 2.35f : 2.9f));
                    double w = 2.0 * Math.PI * notes[v] * t;
                    float brass = (float)(Math.Sin(w) + 0.42 * Math.Sin(w * 2.0) * Math.Exp(-t * 1.8f) + 0.18 * Math.Sin(w * 3.0) * Math.Exp(-t * 2.6f) + 0.06 * Math.Sin(w * 4.0));
                    float vibrato = 1f + 0.07f * (float)Math.Sin(2.0 * Math.PI * 5.2 * t) * (float)Math.Exp(-t * 2.0f);
                    data[i] += brass * env * vibrato * gains[v];
                }
            }
            return Normalize(data, 0.84f, 200);
        }

        private static float[] Normalize(float[] data, float peak, int edgeFade)
        {
            float max = 0f;
            for (int i = 0; i < data.Length; i++) { float a = data[i] < 0f ? -data[i] : data[i]; if (a > max) { max = a; } }
            float scale = max > 0.0001f ? peak / max : 1f;
            for (int i = 0; i < data.Length; i++) { data[i] = FadeEdges(data[i] * scale, i, data.Length, 12, edgeFade); }
            return data;
        }

        public void Dispose()
        {
            if (_disposed) { return; }
            _disposed = true;
            AudioClip[] clips = { _click, _upgrade, _ignition, _milestone };
            for (int i = 0; i < clips.Length; i++) { if (clips[i] != null) { UnityEngine.Object.Destroy(clips[i]); } }
            if (_payout != null)
            {
                for (int i = 0; i < _payout.Length; i++) { if (_payout[i] != null) { UnityEngine.Object.Destroy(_payout[i]); } }
                _payout = null;
            }
            _click = _upgrade = _ignition = _milestone = null;
            if (_root != null) { UnityEngine.Object.Destroy(_root); _root = null; }
            _source = null;
            _bgmSource = null;
            if (_bgm != null) { UnityEngine.Object.Destroy(_bgm); _bgm = null; }
        }
    }
}
