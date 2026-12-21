Shader "Starbase/CleanLit"
{
    Properties
    {
        _BaseColor ("Enamel", Color) = (0.92, 0.95, 0.98, 1)
        _SunDirection ("Toward key light", Vector) = (-0.42, 0.72, -0.55, 0)
        _SunColor ("Sunlight tint", Color) = (1.0, 0.95, 0.87, 1)
        _SkyColor ("Sky fill", Color) = (0.72, 0.88, 1.0, 1)
        _GroundColor ("Ground bounce", Color) = (1.0, 0.86, 0.72, 1)
        _Ambient ("Hemisphere amount", Range(0, 2)) = 0.82
        _Diffuse ("Sun amount", Range(0, 2)) = 0.52
        _SpecStrength ("Soft specular", Range(0, 2)) = 0.24
        _Shininess ("Specular exponent", Range(1, 96)) = 22
        _RimStrength ("Atmosphere rim", Range(0, 1.5)) = 0.12
        _RimPower ("Rim exponent", Range(1, 8)) = 3.2
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry" "RenderPipeline" = "UniversalPipeline" }
        Pass
        {
            Name "CleanForward"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Off
            ZWrite On
            ZTest LEqual
            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex CleanVertex
            #pragma fragment CleanFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                float4 _SunDirection;
                half4 _SunColor;
                half4 _SkyColor;
                half4 _GroundColor;
                half _Ambient;
                half _Diffuse;
                half _SpecStrength;
                half _Shininess;
                half _RimStrength;
                half _RimPower;
            CBUFFER_END

            struct CleanAttributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
            };
            struct CleanVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 normalWS : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
            };

            CleanVaryings CleanVertex(CleanAttributes input)
            {
                CleanVaryings output;
                output.positionWS = TransformObjectToWorld(input.positionOS.xyz);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                output.normalWS = TransformObjectToWorldNormal(input.normalOS);
                return output;
            }

            half4 CleanFragment(CleanVaryings input) : SV_Target
            {
                float3 n = normalize(input.normalWS);
                float3 l = normalize(_SunDirection.xyz);
                float3 v = normalize(_WorldSpaceCameraPos.xyz - input.positionWS);
                half up = saturate(n.y * 0.5 + 0.5);
                half3 fill = lerp(_GroundColor.rgb, _SkyColor.rgb, up);
                half ndl = saturate(dot(n, l));
                half3 h = normalize(l + v);
                half spec = pow(saturate(dot(n, h)), _Shininess) * _SpecStrength;
                half rim = pow(1.0h - saturate(dot(n, v)), _RimPower) * _RimStrength;
                half3 light = fill * _Ambient + _SunColor.rgb * (_Diffuse * ndl);
                half3 color = _BaseColor.rgb * light + _SunColor.rgb * spec + _SkyColor.rgb * rim;
                // A soft shoulder keeps white enamel bright without clipping its cool edge colors.
                color = color / (1.0h + 0.08h * color);
                return half4(color, 1.0h);
            }
            ENDHLSL
        }
    }
    Fallback Off
}
