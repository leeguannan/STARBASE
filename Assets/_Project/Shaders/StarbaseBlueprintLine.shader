// Dark Sci-Fi Aerospace Blueprint: anti-aliased glowing CAD strokes.
// uv.y encodes the distance across a stroke; uv.y == 0.5 is a flat fill.
Shader "Starbase/BlueprintLine"
{
    Properties
    {
        _Color ("Tint", Color) = (1,1,1,1)
        _CoreHalfWidth ("Core Half Width", Range(0.02, 0.5)) = 0.22
        _GlowStrength ("Halo Strength", Range(0, 2)) = 0.55
        _Intensity ("Intensity", Range(0, 3)) = 1.08
    }
    SubShader
    {
        Tags { "RenderType"="Transparent" "Queue"="Transparent" "RenderPipeline"="UniversalPipeline" "IgnoreProjector"="True" "PreviewType"="Plane" }
        Pass
        {
            Name "BlueprintLine"
            Tags { "LightMode"="SRPDefaultUnlit" }
            Blend One OneMinusSrcAlpha
            ZWrite Off
            ZTest LEqual
            Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.5
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Color;
                float _CoreHalfWidth;
                float _GlowStrength;
                float _Intensity;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                half4 color : COLOR;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                half4 color : COLOR;
                float2 uv : TEXCOORD0;
            };

            Varyings Vert(Attributes input)
            {
                Varyings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.color = input.color * _Color;
                output.uv = input.uv;
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                float d = abs(input.uv.y - 0.5) * 2.0;
                float aa = fwidth(d) * 1.35 + 1e-5;
                float edge = _CoreHalfWidth;
                float core = 1.0 - smoothstep(edge - aa, edge + aa, d);
                float halo = saturate(1.0 - d);
                halo = halo * halo * (3.0 - 2.0 * halo);
                float energy = core + halo * _GlowStrength * (1.0 - core);
                half alpha = input.color.a;
                half3 rgb = input.color.rgb * (energy * _Intensity * alpha);
                return half4(rgb, saturate(core * alpha));
            }
            ENDHLSL
        }
    }
    FallBack Off
}
