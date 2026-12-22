// Dark Sci-Fi Aerospace Blueprint: midnight gradient, fine engineering grid, crescent moon,
// sparse stars and one faint dashed orbit arc. Procedural, texture-free, WebGL2 / URP unlit.
Shader "Starbase/BlueprintBg"
{
    Properties
    {
        _TopColor ("Base Top", Color) = (0.027, 0.051, 0.09, 1)
        _BottomColor ("Base Bottom", Color) = (0.043, 0.082, 0.149, 1)
        _FlightTopColor ("Flight Top", Color) = (0.007, 0.02, 0.047, 1)
        _FlightBottomColor ("Flight Bottom", Color) = (0.023, 0.047, 0.106, 1)
        _GridMinorColor ("Minor Grid", Color) = (0.094, 0.188, 0.298, 1)
        _GridMajorColor ("Major Grid", Color) = (0.129, 0.278, 0.42, 1)
        _GridStep ("Grid Step", Float) = 0.21
        _GridMinorEvery ("Minor Every", Float) = 1
        _GridMajorEvery ("Major Every", Float) = 4
        _GridMinorAlpha ("Minor Alpha", Range(0, 1)) = 0.5
        _GridMajorAlpha ("Major Alpha", Range(0, 1)) = 0.78
        _GridFlightAlpha ("Flight Grid Alpha", Range(0, 1)) = 0.1
        _WorldSpan ("World Span", Float) = 12
        _MoonColor ("Moon", Color) = (0.902, 0.941, 1, 1)
        _MoonCenter ("Moon Center (uv)", Vector) = (0.762, 0.672, 0, 0)
        _MoonCut ("Moon Cut (radius, dx, dy, radius)", Vector) = (0.021, 0.0105, 0.0045, 0)
        _MoonAlpha ("Moon Alpha", Range(0, 1)) = 0.52
        _MoonHaloAlpha ("Moon Halo Alpha", Range(0, 1)) = 0.055
        _MoonHaloScale ("Moon Halo Scale", Float) = 3.2
        _StarColor ("Star", Color) = (0.863, 0.922, 1, 1)
        _StarDensity ("Star Density", Float) = 64
        _StarThreshold ("Star Threshold", Range(0, 1)) = 0.972
        _StarSize ("Star Size", Float) = 0.044
        _StarAlpha ("Base Star Alpha", Range(0, 1)) = 0.22
        _StarFlightAlpha ("Flight Star Alpha", Range(0, 1)) = 0.95
        _ArcColor ("Arc", Color) = (0.243, 0.478, 0.682, 1)
        _ArcCenter ("Arc Center (uv)", Vector) = (0.44, 0.36, 0, 0)
        _ArcRadius ("Arc Radius", Vector) = (0.56, 1.18, 0, 0)
        _ArcRotation ("Arc Rotation Deg", Float) = 24
        _ArcAlpha ("Arc Alpha", Range(0, 1)) = 0.2
        _ArcDashCount ("Arc Dash Count", Float) = 46
        _FlightBlend ("Flight Blend", Range(0, 1)) = 0
        _FlightTravel ("Flight Travel", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Background" "Queue"="Background" "RenderPipeline"="UniversalPipeline" "IgnoreProjector"="True" "PreviewType"="Plane" }
        Pass
        {
            Name "BlueprintBg"
            Tags { "LightMode"="SRPDefaultUnlit" }
            Blend One Zero
            ZWrite Off
            ZTest Always
            Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.5
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _TopColor;
                half4 _BottomColor;
                half4 _FlightTopColor;
                half4 _FlightBottomColor;
                half4 _GridMinorColor;
                half4 _GridMajorColor;
                half4 _MoonColor;
                half4 _StarColor;
                half4 _ArcColor;
                float _GridStep;
                float _GridMinorEvery;
                float _GridMajorEvery;
                float _GridMinorAlpha;
                float _GridMajorAlpha;
                float _GridFlightAlpha;
                float _WorldSpan;
                float4 _MoonCenter;
                float4 _MoonCut;
                float _MoonAlpha;
                float _MoonHaloAlpha;
                float _MoonHaloScale;
                float _StarDensity;
                float _StarThreshold;
                float _StarSize;
                float _StarAlpha;
                float _StarFlightAlpha;
                float4 _ArcCenter;
                float4 _ArcRadius;
                float _ArcRotation;
                float _ArcAlpha;
                float _ArcDashCount;
                float _FlightBlend;
                float _FlightTravel;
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

            float Hash21(float2 p)
            {
                float3 p3 = frac(float3(p.xyx) * 0.1031);
                p3 += dot(p3, p3.yzx + 33.33);
                return frac((p3.x + p3.y) * p3.z);
            }

            float GridLine(float2 world, float stepSize)
            {
                float2 g = world / stepSize;
                float2 fw = fwidth(g);
                float2 d = abs(frac(g - 0.5) - 0.5) / max(fw, 1e-5);
                float stroke = 1.0 - saturate(min(d.x, d.y));
                return stroke;
            }

            float MajorMask(float2 world, float stepSize)
            {
                float2 g = world / stepSize;
                float2 nearest = floor(g + 0.5);
                float2 rem = abs(fmod(nearest, 1000.0));
                float mx = step(0.5, fmod(rem.x + 0.5, _GridMajorEvery * _GridMinorEvery));
                float my = step(0.5, fmod(rem.y + 0.5, _GridMajorEvery * _GridMinorEvery));
                return max(mx, my);
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float2 uv = input.uv;
                float aspect = _ScreenParams.x / max(_ScreenParams.y, 1.0);
                float flight = saturate(_FlightBlend);

                half3 baseTop = lerp(_TopColor.rgb, _FlightTopColor.rgb, flight);
                half3 baseBottom = lerp(_BottomColor.rgb, _FlightBottomColor.rgb, flight);
                float grad = smoothstep(0.0, 1.0, uv.y);
                half3 col = lerp(baseBottom, baseTop, grad);
                // A restrained midnight-blue lift around the upper sky for depth.
                float2 radial = float2((uv.x - 0.5) * aspect, uv.y - 0.62);
                float lift = exp(-dot(radial, radial) * 4.2);
                col += half3(0.012, 0.032, 0.064) * (lift * (1.0 - 0.55 * flight));

                // Engineering blueprint grid: fine 1px minor cells, brighter every fourth line.
                float2 world = float2((uv.x - 0.5) * aspect, uv.y - 0.5) * _WorldSpan;
                float minor = GridLine(world, _GridStep);
                float major = GridLine(world, _GridStep * _GridMajorEvery);
                float majorMask = MajorMask(world, _GridStep);
                float gridStrength = (1.0 - flight) * (1.0 - flight);
                half3 minorCol = _GridMinorColor.rgb * (minor * _GridMinorAlpha * gridStrength * (1.0 - 0.45 * majorMask));
                half3 majorCol = _GridMajorColor.rgb * (major * _GridMajorAlpha * gridStrength);
                col += minorCol + majorCol;

                // Soft crescent moon.
                float2 mc = float2((uv.x - _MoonCenter.x) * aspect, uv.y - _MoonCenter.y);
                float mr = _MoonCut.x;
                float crescent = 1.0 - smoothstep(mr * 0.92, mr * 1.06, length(mc));
                float2 cut = float2((uv.x - _MoonCenter.x - _MoonCut.y) * aspect, uv.y - _MoonCenter.y - _MoonCut.z);
                float carve = 1.0 - smoothstep(mr * 0.92, mr * 1.06, length(cut));
                float moon = saturate(crescent - carve);
                float halo = exp(-dot(mc, mc) / (mr * mr * _MoonHaloScale));
                col += _MoonColor.rgb * (moon * _MoonAlpha + halo * _MoonHaloAlpha) * (1.0 - smoothstep(0.0, 0.22, flight));

                // Sparse stars from a cheap deterministic hash; denser at high altitude.
                float2 sp = float2(uv.x * aspect, uv.y) * _StarDensity;
                float2 cell = floor(sp);
                float h = Hash21(cell);
                float2 local = frac(sp);
                float2 centre = float2(Hash21(cell + 17.3), Hash21(cell + 41.7));
                float sd = length(local - centre);
                float star = smoothstep(_StarSize, 0.0, sd);
                star = star * star * step(_StarThreshold, h);
                float starAlpha = lerp(_StarAlpha, _StarFlightAlpha, flight);
                float twinkle = 0.72 + 0.28 * Hash21(cell + 7.1);
                col += _StarColor.rgb * (star * starAlpha * twinkle);

                // One very faint dashed orbital arc across the backdrop.
                float2 q = float2((uv.x - _ArcCenter.x) * aspect, uv.y - _ArcCenter.y);
                float rot = radians(_ArcRotation);
                float cs = cos(rot);
                float sn = sin(rot);
                float2 qr = float2(q.x * cs + q.y * sn, -q.x * sn + q.y * cs);
                float2 rr = max(_ArcRadius.xy, 1e-3);
                float2 en = qr / rr;
                float d = length(en);
                float aa = fwidth(d) * 0.9 + 1e-5;
                float ring = 1.0 - saturate(abs(d - 1.0) / aa);
                float ang = atan2(en.y, en.x);
                float phase = frac(ang * 0.15915494 * _ArcDashCount);
                float dash = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.58, 0.66, phase));
                col += _ArcColor.rgb * (ring * dash * _ArcAlpha * (1.0 - flight) * (1.0 - flight));

                // Pure deep-space ascent: three independent star strata drift downward as altitude and speed rise.
                // At low altitude the layers only breathe; at high speed they elongate into restrained ion streaks.
                float travel = _FlightTravel;
                for (int layer = 0; layer < 3; layer++)
                {
                    float fi = (float)layer;
                    float density = 18.0 + fi * 11.0;
                    float speed = 0.32 + fi * 0.38;
                    float2 p = float2(uv.x * aspect, uv.y) * density;
                    p.x += sin(travel * 0.17 + fi * 1.9) * (0.08 + fi * 0.035);
                    p.y += travel * speed;
                    float2 id = floor(p);
                    float2 local = frac(p);
                    float hash = Hash21(id + fi * 37.17);
                    float threshold = 0.84 + fi * 0.035;
                    float2 centre = float2(0.18 + 0.64 * Hash21(id + 11.3 + fi), 0.18 + 0.64 * Hash21(id + 29.7 + fi));
                    float2 dv = local - centre;
                    float radius = 0.018 + fi * 0.012 + 0.018 * Hash21(id + 5.1 + fi);
                    float core = smoothstep(radius, 0.0, length(dv));
                    float streak = exp(-pow(dv.x / (radius * 0.52), 2.0)) * exp(-pow(dv.y / (0.08 + fi * 0.13), 2.0));
                    float slow = core * (0.72 + 0.28 * sin(travel * (1.2 + fi * 0.47) + hash * 43.0));
                    float alphaLayer = lerp(slow, max(slow, streak * step(0.955, hash)), smoothstep(0.15, 0.72, flight));
                    half3 starTint = lerp(half3(0.62, 0.80, 1.0), half3(1.0, 0.86, 0.68), step(0.92, Hash21(id + 93.1)));
                    col += starTint * (alphaLayer * step(threshold, hash) * flight * (0.68 - fi * 0.13));
                }

                return half4(col, 1.0);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
