Shader "Starbase/StageAtmosphere"
{
    Properties
    {
        _AltitudeNormalized ("Altitude Normalized", Range(0, 1)) = 0
        _SeaTop ("Sea Top", Color) = (0.08, 0.37, 0.66, 1)
        _SeaHorizon ("Sea Horizon", Color) = (0.55, 0.84, 0.95, 1)
        _StratosphereTop ("Stratosphere Top", Color) = (0.04, 0.18, 0.47, 1)
        _StratosphereHorizon ("Stratosphere Horizon", Color) = (0.25, 0.60, 0.85, 1)
        _NearSpaceTop ("Near Space Top", Color) = (0.012, 0.027, 0.086, 1)
        _NearSpaceHorizon ("Near Space Horizon", Color) = (0.047, 0.17, 0.38, 1)
        _DeepSpaceTop ("Deep Space Top", Color) = (0.0, 0.004, 0.024, 1)
        _DeepSpaceHorizon ("Deep Space Horizon", Color) = (0.004, 0.016, 0.059, 1)
        _LimbCore ("Limb Core", Color) = (0.55, 0.86, 1.0, 1)
        _LimbGlow ("Limb Glow", Color) = (0.13, 0.40, 0.87, 1)
        _LimbPlanet ("Limb Planet", Color) = (0.008, 0.039, 0.137, 1)
        _StarColor ("Star Color", Color) = (0.92, 0.96, 1.0, 1)
        _StarDensity ("Star Density", Float) = 30
        _StarSeed ("Star Seed", Float) = 4.37
        _StarSize ("Star Size", Float) = 0.085
        _StarBrightness ("Star Brightness", Float) = 0.9
        _StarVisibilityStart ("Star Reveal Start", Float) = 0.36
        _StarVisibilityFull ("Star Reveal Full", Float) = 0.82
        _LimbRevealStart ("Limb Reveal Start", Float) = 0.45
        _LimbRevealEnd ("Limb Reveal End", Float) = 0.92
        _LimbArcBase ("Limb Arc Base", Float) = 0.205
        _LimbArcBulge ("Limb Arc Bulge", Float) = 0.085
        _LimbGlowWidth ("Limb Glow Width", Float) = 0.105
        _LimbCoreWidth ("Limb Core Width", Float) = 0.035
        _LimbStrength ("Limb Strength", Float) = 1
        _PlanetShade ("Planet Shade", Float) = 0.55
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry" "RenderPipeline" = "UniversalPipeline" }
        Pass
        {
            Name "Atmosphere"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Off
            ZWrite Off
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float _AltitudeNormalized;
                half4 _SeaTop;
                half4 _SeaHorizon;
                half4 _StratosphereTop;
                half4 _StratosphereHorizon;
                half4 _NearSpaceTop;
                half4 _NearSpaceHorizon;
                half4 _DeepSpaceTop;
                half4 _DeepSpaceHorizon;
                half4 _LimbCore;
                half4 _LimbGlow;
                half4 _LimbPlanet;
                half4 _StarColor;
                float _StarDensity;
                float _StarSeed;
                float _StarSize;
                float _StarBrightness;
                float _StarVisibilityStart;
                float _StarVisibilityFull;
                float _LimbRevealStart;
                float _LimbRevealEnd;
                float _LimbArcBase;
                float _LimbArcBulge;
                float _LimbGlowWidth;
                float _LimbCoreWidth;
                float _LimbStrength;
                float _PlanetShade;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
            };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uv = input.uv;
                return output;
            }

            float2 Hash22(float2 p)
            {
                float3 q = frac(float3(p.xyx) * float3(0.1031, 0.1030, 0.0973));
                q += dot(q, q.yzx + 33.33);
                return frac((q.xx + q.yz) * q.zy);
            }

            float StarLayer(float2 p, float grid, float seed, float size)
            {
                float2 cell = floor(p * grid);
                float2 local = frac(p * grid) - 0.5;
                float2 rnd = Hash22(cell + seed);
                float2 offset = (rnd - 0.5) * 0.72;
                float radius = length(local - offset);
                float brightness = lerp(0.38, 1.0, Hash22(cell + seed + 9.7).x);
                return smoothstep(size, 0.0, radius) * brightness;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float h = saturate(_AltitudeNormalized);
                float2 uv = input.uv;
                float toStrato = smoothstep(0.0, 1.0 / 3.0, h);
                float toNear = smoothstep(1.0 / 3.0, 2.0 / 3.0, h);
                float toDeep = smoothstep(2.0 / 3.0, 1.0, h);
                half3 top = lerp(_SeaTop.rgb, _StratosphereTop.rgb, toStrato);
                top = lerp(top, _NearSpaceTop.rgb, toNear);
                top = lerp(top, _DeepSpaceTop.rgb, toDeep);
                half3 horizon = lerp(_SeaHorizon.rgb, _StratosphereHorizon.rgb, toStrato);
                horizon = lerp(horizon, _NearSpaceHorizon.rgb, toNear);
                horizon = lerp(horizon, _DeepSpaceHorizon.rgb, toDeep);
                half3 sky = lerp(horizon, top, pow(saturate(uv.y), 0.72));

                float limbReveal = smoothstep(_LimbRevealStart, _LimbRevealEnd, h);
                float starReveal = smoothstep(_StarVisibilityStart, _StarVisibilityFull, h);
                float aspect = 0.5625;
                float2 starUv = float2(uv.x * aspect, uv.y);
                float starA = StarLayer(starUv, _StarDensity, _StarSeed, _StarSize);
                float starB = StarLayer(starUv, _StarDensity * 1.73, _StarSeed + 23.1, _StarSize * 0.72);
                float stars = saturate(starA + starB * 0.55) * starReveal * _StarBrightness;

                float centered = (uv.x - 0.5) * 2.0;
                float arc = _LimbArcBase + _LimbArcBulge * saturate(1.0 - centered * centered);
                float distanceToLimb = uv.y - arc;
                float glow = exp(-abs(distanceToLimb) / max(_LimbGlowWidth, 0.001));
                float core = exp(-abs(distanceToLimb) / max(_LimbCoreWidth, 0.001));
                float planet = smoothstep(arc + 0.005, arc - 0.005, uv.y) * limbReveal;

                half3 color = sky;
                color += _StarColor.rgb * stars * (1.0 - planet * 0.96);
                half3 atmosphere = _LimbGlow.rgb * (glow * 0.82 + core * 0.38);
                color = lerp(color, color + atmosphere * _LimbStrength, limbReveal);
                half3 surface = lerp(_LimbPlanet.rgb, _LimbGlow.rgb, saturate(0.16 + glow * 0.50) * _PlanetShade);
                color = lerp(color, surface + _LimbCore.rgb * core * 0.52 * _LimbStrength, planet);
                color += _LimbCore.rgb * core * limbReveal * 0.68 * _LimbStrength;
                return half4(saturate(color), 1.0);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
