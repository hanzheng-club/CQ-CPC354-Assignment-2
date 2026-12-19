#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;

uniform mat4 uModelMatrix; // identity for overlay lines, the object's model matrix for colour-ID picking
uniform mat4 uViewMatrix;
uniform mat4 uProjMatrix;

void main() {
    gl_Position = uProjMatrix * uViewMatrix * uModelMatrix * vec4(aPosition, 1.0);
}