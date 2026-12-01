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
uniform float uUvScale;

out vec4 fragColor;

void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uLightPos - vWorldPos);
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 H = normalize(L + V); // Blinn-Phong halfway vector

    // Base albedo (textured or solid colour)
    vec4 baseColor = uColor;
    if (uUseTexture) {
        vec4 texSample = texture(uTexture, vTexCoord * uUvScale);
        baseColor = vec4(texSample.rgb * uColor.rgb, texSample.a * uColor.a);
    }

    // Blinn-Phong lighting terms
    vec3 ambient = uAmbientStrength * baseColor.rgb;
    float diff = max(dot(N, L), 0.0);
    vec3 diffuse = uDiffuseStrength * diff * baseColor.rgb;

    float spec = (diff > 0.0) ? pow(max(dot(N, H), 0.0), uShininess) : 0.0;
    vec3 specular = uSpecularStrength * spec * vec3(1.0);

    fragColor = vec4(ambient + diffuse + specular, baseColor.a);
}