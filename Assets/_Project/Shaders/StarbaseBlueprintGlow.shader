// Dark Sci-Fi Aerospace Blueprint: radial glow lobes for engine plumes, warm ambient halos,
// layered translucent smoke puffs and Earth's atmosphere bloom. uv.x is normalised radius 0..1.
Shader "Starbase/BlueprintGlow"
{
    Properties
    {
        _Color ("Tint", Color) = (1,1,1,1)
        _Falloff ("Radial Falloff", Range(0.2, 8)) = 1.6
        _Intensity ("Intensity", Range(0, 4)) = 1.0
        _Occlude ("Occlusion", Range(0, 1)) = 0.0
    }
    SubShader
    {
        Tags { "RenderType"="Transparent" "Queue"="Transparent" "RenderPipeline"="UniversalPipeline" "IgnoreProjector"="True" "PreviewType"="Plane" }
        Pass
        {
            Name "BlueprintGlow"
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
                float _Falloff;
                float _Intensity;
                float _Occlude;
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
                float r = saturate(input.uv.x);
                half f = pow(saturate(1.0 - r), _Falloff);
                half a = f * input.color.a;
                half3 rgb = input.color.rgb * (a * _Intensity);
                return half4(rgb, saturate(a * _Occlude));
            }
            ENDHLSL
        }
    }
    FallBack Off
}
