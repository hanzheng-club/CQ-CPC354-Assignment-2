import { createFloorTexture, createCrateTexture } from './textures.js';

/**
 * Computes the 3x3 normal matrix: transpose(inverse(upperLeft3x3(m)))
 * Expects m as a column-major 16-element Float32Array.
 */
function computeNormalMatrix3(m) {
    const a00 = m[0], a01 = m[4], a02 = m[8];
    const a10 = m[1], a11 = m[5], a12 = m[9];
    const a20 = m[2], a21 = m[6], a22 = m[10];

    const c00 = a11 * a22 - a12 * a21;
    const c01 = a12 * a20 - a10 * a22;
    const c02 = a10 * a21 - a11 * a20;

    const c10 = a02 * a21 - a01 * a22;
    const c11 = a00 * a22 - a02 * a20;
    const c12 = a01 * a20 - a00 * a21;

    const c20 = a01 * a12 - a02 * a11;
    const c21 = a02 * a10 - a00 * a12;
    const c22 = a00 * a11 - a01 * a10;

    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-8) {
        return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
    const invDet = 1.0 / det;

    // Column-major 3x3 layout for gl.uniformMatrix3fv
    return new Float32Array([
        c00 * invDet, c10 * invDet, c20 * invDet,
        c01 * invDet, c11 * invDet, c21 * invDet,
        c02 * invDet, c12 * invDet, c22 * invDet
    ]);
}

function toFloat32(data) {
    if (data instanceof Float32Array) return data;
    if (Array.isArray(data) && Array.isArray(data[0])) {
        return new Float32Array(data.flat());
    }
    return new Float32Array(data);
}

export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl2', { antialias: true });
        if (!this.gl) {
            throw new Error('WebGL 2.0 is not supported by this browser.');
        }

        this.program = null;
        this.uniforms = {};
        this.meshes = new Map();
        this.textures = new Map();

        // Blinn-Phong lighting constants (record these for Report Section 4)
        this.lightPos = [4.0, 9.0, 6.0];
        this.ambientStrength = 0.25;
        this.diffuseStrength = 0.75;
        this.specularStrength = 0.35;
    }

    async init() {
        const gl = this.gl;

        // 1. Load & compile GLSL ES 3.00 shaders
        const [vertSrc, fragSrc] = await Promise.all([
            fetch('./shaders/main.vert.glsl').then(r => r.text()),
            fetch('./shaders/main.frag.glsl').then(r => r.text())
        ]);
        this.program = this._createProgram(vertSrc, fragSrc);

        // 2. Cache uniform locations
        const names = [
            'uModelMatrix', 'uViewMatrix', 'uProjMatrix', 'uNormalMatrix',
            'uLightPos', 'uCameraPos',
            'uAmbientStrength', 'uDiffuseStrength', 'uSpecularStrength', 'uShininess',
            'uColor', 'uUseTexture', 'uTexture', 'uUvScale'
        ];
        for (const name of names) {
            this.uniforms[name] = gl.getUniformLocation(this.program, name);
        }

        // 3. Create procedural textures
        this.textures.set('floor', createFloorTexture(gl));
        this.textures.set('crate', createCrateTexture(gl));

        // 4. Configure WebGL 2.0 pipeline state
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.frontFace(gl.CCW);
        gl.clearColor(0.11, 0.12, 0.16, 1.0);

        this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    }

    registerMesh(name, { positions, normals, uvs }) {
        const gl = this.gl;
        const posArr = toFloat32(positions);
        const normArr = toFloat32(normals);
        const uvArr = toFloat32(uvs);

        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        this._bindAttrib(posArr, 0, 3);  // layout(location = 0) aPosition
        this._bindAttrib(normArr, 1, 3); // layout(location = 1) aNormal
        this._bindAttrib(uvArr, 2, 2);   // layout(location = 2) aTexCoord

        gl.bindVertexArray(null);
        this.meshes.set(name, { vao, vertexCount: posArr.length / 3 });
    }

    resize(width, height) {
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(width * dpr));
        const h = Math.max(1, Math.round(height * dpr));
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
        this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    /**
     * viewMatrix & projMatrix must be column-major Float32Array(16) (use flatten() with MVnew.js).
     */
    beginFrame(viewMatrix, projMatrix, cameraPos) {
        const gl = this.gl;
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(this.program);

        gl.uniformMatrix4fv(this.uniforms.uViewMatrix, false, viewMatrix);
        gl.uniformMatrix4fv(this.uniforms.uProjMatrix, false, projMatrix);
        gl.uniform3fv(this.uniforms.uCameraPos, cameraPos);

        gl.uniform3fv(this.uniforms.uLightPos, this.lightPos);
        gl.uniform1f(this.uniforms.uAmbientStrength, this.ambientStrength);
        gl.uniform1f(this.uniforms.uDiffuseStrength, this.diffuseStrength);
        gl.uniform1f(this.uniforms.uSpecularStrength, this.specularStrength);
    }

    /**
     * modelMatrix must be a column-major Float32Array(16).
     */
    drawMesh(meshName, modelMatrix, {
        color = [1.0, 1.0, 1.0, 1.0],
        textureName = null,
        uvScale = 1.0,
        shininess = 48.0
    } = {}) {
        const gl = this.gl;
        const mesh = this.meshes.get(meshName);
        if (!mesh) return;

        const normalMat = computeNormalMatrix3(modelMatrix);
        gl.uniformMatrix4fv(this.uniforms.uModelMatrix, false, modelMatrix);
        gl.uniformMatrix3fv(this.uniforms.uNormalMatrix, false, normalMat);
        gl.uniform4fv(this.uniforms.uColor, color);
        gl.uniform1f(this.uniforms.uShininess, shininess);
        gl.uniform1f(this.uniforms.uUvScale, uvScale);

        const tex = textureName ? this.textures.get(textureName) : null;
        if (tex) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.uniform1i(this.uniforms.uTexture, 0);
            gl.uniform1i(this.uniforms.uUseTexture, 1);
        } else {
            gl.uniform1i(this.uniforms.uUseTexture, 0);
        }

        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
        gl.bindVertexArray(null);
    }

    _bindAttrib(data, location, size) {
        const gl = this.gl;
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    }

    _compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Shader compile error:\n${log}`);
        }
        return shader;
    }

    _createProgram(vertSrc, fragSrc) {
        const gl = this.gl;
        const vs = this._compileShader(gl.VERTEX_SHADER, vertSrc);
        const fs = this._compileShader(gl.FRAGMENT_SHADER, fragSrc);
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(prog);
            gl.deleteProgram(prog);
            throw new Error(`Program link error:\n${log}`);
        }
        return prog;
    }
}