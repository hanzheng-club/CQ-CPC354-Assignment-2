#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vTexCoord;

uniform vec3 uLightPos;
uniform vec3 uCameraPos;

uniform float uAmbientStrength;
uniform float uDiffuseStrength;
uniform float uSpecularStrength;
uniform float uShininess;

uniform vec4 uColor;
uniform bool uUseTexture;
uniform sampler2D uTexture;
uniform bool uUseGlossMap;
uniform sampler2D uGlossMap;
uniform float uUvScale;

uniform bool uEnableFog;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;

out vec4 fragColor;

void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uLightPos - vWorldPos);
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 H = normalize(L + V);

    vec2 uv = vTexCoord * uUvScale;

    // Base albedo (textured or solid colour)
    vec4 baseColor = uColor;
    if (uUseTexture) {
        vec4 texSample = texture(uTexture, uv);
        baseColor = vec4(texSample.rgb * uColor.rgb, texSample.a * uColor.a);
    }

    // brighter gloss = wetter & shinier
    float specStrength = uSpecularStrength;
    float shininess = uShininess;
    if (uUseGlossMap) {
        float gloss = texture(uGlossMap, uv).r;
        specStrength = uSpecularStrength * (0.15 + 1.6 * gloss);
        shininess = mix(8.0, 96.0, gloss * gloss);
    }

    // Blinn-Phong lighting terms
    vec3 ambient = uAmbientStrength * baseColor.rgb;
    float diff = max(dot(N, L), 0.0);
    vec3 diffuse = uDiffuseStrength * diff * baseColor.rgb;

    float spec = (diff > 0.0) ? pow(max(dot(N, H), 0.0), shininess) : 0.0;
    vec3 specular = specStrength * spec * vec3(1.0);

    vec3 litColor = ambient + diffuse + specular;

    // Linear distance fog (blends distant fragments into sky colour)
    if (uEnableFog) {
        float dist = length(uCameraPos - vWorldPos);
        float fogFactor = clamp((uFogFar - dist) / (uFogFar - uFogNear), 0.0, 1.0);
        litColor = mix(uFogColor, litColor, fogFactor);
    }

    fragColor = vec4(litColor, baseColor.a);
}