Shader "Starbase/CleanGlow"
{
    Properties
    {
        _BaseColor ("Tint", Color) = (1, 1, 1, 1)
        _Opacity ("Opacity", Range(0, 2)) = 1
        _Intensity ("Intensity", Range(0, 3)) = 1
        _VertexTint ("Use painted vertex colors", Range(0, 1)) = 0
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "Queue" = "Transparent" "RenderPipeline" = "UniversalPipeline" "IgnoreProjector" = "True" }
        Pass
        {
            Name "CleanColor"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Off
            ZWrite Off
            ZTest LEqual
            Blend SrcAlpha OneMinusSrcAlpha
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex GlowVertex
            #pragma fragment GlowFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half _Opacity;
                half _Intensity;
                half _VertexTint;
            CBUFFER_END
            struct GlowAttributes
            {
                float4 positionOS : POSITION;
                float4 color : COLOR;
            };
            struct GlowVaryings
            {
                float4 positionCS : SV_POSITION;
                half4 color : COLOR0;
            };
            GlowVaryings GlowVertex(GlowAttributes input)
            {
                GlowVaryings output;
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                half4 plain = half4(1, 1, 1, 1);
                output.color = lerp(plain, input.color, _VertexTint);
                return output;
            }
            half4 GlowFragment(GlowVaryings input) : SV_Target
            {
                half4 color = input.color * _BaseColor * _Intensity;
                color.a = saturate(color.a * _Opacity);
                return color;
            }
            ENDHLSL
        }
    }
    Fallback Off
}
