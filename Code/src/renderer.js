import { loadImageTexture } from './textures.js';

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

    return new Float32Array([
        c00 * invDet, c10 * invDet, c20 * invDet,
        c01 * invDet, c11 * invDet, c21 * invDet,
        c02 * invDet, c12 * invDet, c22 * invDet
    ]);
}

const IDENTITY = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
]);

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
        this.gl = canvas.getContext('webgl2', { antialias: true, stencil: true }); // stencil: shadows
        if (!this.gl) {
            throw new Error('WebGL 2.0 is not supported by this browser.');
        }

        // Main Blinn-Phong program
        this.program = null;
        this.uniforms = {};

        // Unlit overlay program (Bézier curve & control polygon)
        this.overlayProgram = null;
        this.overlayUniforms = {};
        this.overlayVao = null;
        this.overlayVbo = null;

        this.meshes = new Map();
        this.textures = new Map();

        // Cached camera matrices per frame for overlay pass
        this._viewMatrix = null;
        this._projMatrix = null;

        // Blinn-Phong lighting constants
        this.lightPos = [4.0, 9.0, 6.0];
        this.ambientStrength = 0.25;
        this.diffuseStrength = 0.75;
        this.specularStrength = 0.35;
    }

    async init() {
        const gl = this.gl;

        // 1. Load & compile main Blinn-Phong shader + unlit overlay shader
        const [mainVert, mainFrag, overlayVert, overlayFrag] = await Promise.all([
            this._loadText('./shaders/main.vert.glsl'),
            this._loadText('./shaders/main.frag.glsl'),
            this._loadText('./shaders/overlay.vert.glsl'),
            this._loadText('./shaders/overlay.frag.glsl')
        ]);

        this.program = this._createProgram(mainVert, mainFrag);
        this.overlayProgram = this._createProgram(overlayVert, overlayFrag);

        // 2. Cache uniform locations
        const mainNames = [
            'uModelMatrix', 'uViewMatrix', 'uProjMatrix', 'uNormalMatrix',
            'uLightPos', 'uCameraPos',
            'uAmbientStrength', 'uDiffuseStrength', 'uSpecularStrength', 'uShininess',
            'uColor', 'uUseTexture', 'uTexture', 'uUseGlossMap', 'uGlossMap', 'uUvScale',
            'uEnableFog', 'uFogColor', 'uFogNear', 'uFogFar'
        ];
        for (const name of mainNames) {
            this.uniforms[name] = gl.getUniformLocation(this.program, name);
        }

        const overlayNames = ['uModelMatrix', 'uViewMatrix', 'uProjMatrix', 'uColor'];
        for (const name of overlayNames) {
            this.overlayUniforms[name] = gl.getUniformLocation(this.overlayProgram, name);
        }

        // 3. Allocate reusable VAO + dynamic VBO for overlay lines (Bézier curve & control polygon)
        this.overlayVao = gl.createVertexArray();
        this.overlayVbo = gl.createBuffer();
        gl.bindVertexArray(this.overlayVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.overlayVbo);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);

        // 4. Load image textures 
        const [floorTex, floorGlossTex, rockTex, rockGlossTex] = await Promise.all([
            loadImageTexture(gl, './textures/road_color.jpg', gl.REPEAT),
            loadImageTexture(gl, './textures/road_gloss.jpg', gl.REPEAT),
            loadImageTexture(gl, './textures/rock_color.jpg', gl.REPEAT),
            loadImageTexture(gl, './textures/rock_gloss.jpg', gl.REPEAT)
        ]);
        this.textures.set('floor', floorTex);
        this.textures.set('floorGloss', floorGlossTex);
        this.textures.set('rock', rockTex);
        this.textures.set('rockGloss', rockGlossTex);

        // 5. Default WebGL state
        this.clearColor = [0.24, 0.28, 0.33, 1.0]; // Overcast outdoor slate
        gl.clearColor(...this.clearColor);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);

        this.setFog({
            enabled: true,
            color: [0.24, 0.28, 0.33],
            near: 6.0,
            far: 15.0
        });

        this.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    }

    registerMesh(name, { positions, normals, uvs }) {
        const gl = this.gl;
        const posArr = toFloat32(positions);
        const normArr = toFloat32(normals);
        const uvArr = toFloat32(uvs);

        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        this._bindAttrib(posArr, 0, 3);
        this._bindAttrib(normArr, 1, 3);
        this._bindAttrib(uvArr, 2, 2);

        gl.bindVertexArray(null);
        this.meshes.set(name, { vao, vertexCount: posArr.length / 3 });
    }

    setFog({ enabled = true, color = [0.24, 0.28, 0.33], near = 8.0, far = 20.0 } = {}) {
        const gl = this.gl;
        gl.useProgram(this.program);
        gl.uniform1i(this.uniforms.uEnableFog, enabled ? 1 : 0);
        gl.uniform3fv(this.uniforms.uFogColor, color);
        gl.uniform1f(this.uniforms.uFogNear, near);
        gl.uniform1f(this.uniforms.uFogFar, far);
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

    beginFrame(viewMatrix, projMatrix, cameraPos) {
        const gl = this.gl;
        this._viewMatrix = viewMatrix;
        this._projMatrix = projMatrix;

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

    drawMesh(meshName, modelMatrix, {
        color = [1.0, 1.0, 1.0, 1.0],
        textureName = null,
        glossName = null,
        uvScale = 1.0,
        shininess = 48.0
    } = {}) {
        const gl = this.gl;
        const mesh = this.meshes.get(meshName);
        if (!mesh) return;

        gl.useProgram(this.program);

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

        const glossTex = glossName ? this.textures.get(glossName) : null;
        if (glossTex) {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, glossTex);
            gl.uniform1i(this.uniforms.uGlossMap, 1);
            gl.uniform1i(this.uniforms.uUseGlossMap, 1);
        } else {
            gl.uniform1i(this.uniforms.uUseGlossMap, 0);
        }

        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
        gl.bindVertexArray(null);
    }

    /**
     * Draws a translucent mesh using alpha blending.
     * MUST be called AFTER all opaque meshes are drawn.
     */
    drawTranslucentMesh(meshName, modelMatrix, {
        color = [0.15, 0.90, 0.45, 0.40],
        shininess = 32.0
    } = {}) {
        const gl = this.gl;
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false); // Prevent translucent pad from occluding objects behind it

        this.drawMesh(meshName, modelMatrix, { color, shininess });

        gl.depthMask(true);
        gl.disable(gl.BLEND);
    }

    /**
     * Draws unlit 3D lines for cubic Bézier curve and control polygon overlay.
     */
    drawOverlayLines(points, color = [0.2, 0.9, 1.0, 1.0], mode = 'LINE_STRIP') {
        const gl = this.gl;
        const flat = toFloat32(points);
        const vertexCount = flat.length / 3;
        if (vertexCount < 2 || !this._viewMatrix || !this._projMatrix) return;

        gl.useProgram(this.overlayProgram);
        gl.uniformMatrix4fv(this.overlayUniforms.uViewMatrix, false, this._viewMatrix);
        gl.uniformMatrix4fv(this.overlayUniforms.uProjMatrix, false, this._projMatrix);
        gl.uniformMatrix4fv(this.overlayUniforms.uModelMatrix, false, IDENTITY);
        gl.uniform4fv(this.overlayUniforms.uColor, color);

        gl.bindVertexArray(this.overlayVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.overlayVbo);
        gl.bufferData(gl.ARRAY_BUFFER, flat, gl.DYNAMIC_DRAW);

        const glMode = mode === 'LINES' ? gl.LINES : gl.LINE_STRIP;
        gl.drawArrays(glMode, 0, vertexCount);

        gl.bindVertexArray(null);
    }

    /**
     * Planar shadows: draws meshes squashed onto the floor (the caller passes shadow · model) in a
     * translucent dark colour. The stencil buffer lets each floor pixel darken only once, so
     * overlapping parts do not make darker patches; polygon offset keeps them above the floor.
     */
    beginShadows() {
        const gl = this.gl;
        gl.useProgram(this.overlayProgram);
        gl.uniformMatrix4fv(this.overlayUniforms.uViewMatrix, false, this._viewMatrix);
        gl.uniformMatrix4fv(this.overlayUniforms.uProjMatrix, false, this._projMatrix);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE); // projection flips some faces' winding
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1, -1);
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilFunc(gl.EQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    }

    drawShadow(meshName, modelMatrix, color = [0.02, 0.03, 0.05, 0.45]) {
        const gl = this.gl;
        const mesh = this.meshes.get(meshName);
        if (!mesh) return;
        gl.uniformMatrix4fv(this.overlayUniforms.uModelMatrix, false, modelMatrix);
        gl.uniform4fv(this.overlayUniforms.uColor, color);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
        gl.bindVertexArray(null);
    }

    endShadows() {
        const gl = this.gl;
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.enable(gl.CULL_FACE);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
    }

    /**
     * Colour-ID picking: draws the scene into an offscreen framebuffer where every mesh is a flat
     * colour encoding its id (drawScene calls drawId), then reads the pixel under (x, y) with
     * gl.readPixels. x, y are CSS pixels from the canvas top-left. Returns the id (0 = nothing).
     */
    pickAt(x, y, drawScene) {
        const gl = this.gl;
        const w = this.canvas.width, h = this.canvas.height;
        if (!this._pick || this._pick.w !== w || this._pick.h !== h) this._createPickTarget(w, h);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this._pick.fbo);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(this.overlayProgram);
        gl.uniformMatrix4fv(this.overlayUniforms.uViewMatrix, false, this._viewMatrix);
        gl.uniformMatrix4fv(this.overlayUniforms.uProjMatrix, false, this._projMatrix);
        drawScene();

        const dpr = w / this.canvas.clientWidth;
        const px = new Uint8Array(4);
        gl.readPixels(Math.floor(x * dpr), Math.floor(h - y * dpr - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(...this.clearColor);
        return px[0];
    }

    // Draws a mesh in flat colour (id, 0, 0) for the picking pass.
    drawId(meshName, modelMatrix, id) {
        const gl = this.gl;
        const mesh = this.meshes.get(meshName);
        if (!mesh) return;
        gl.uniformMatrix4fv(this.overlayUniforms.uModelMatrix, false, modelMatrix);
        gl.uniform4fv(this.overlayUniforms.uColor, [id / 255, 0, 0, 1]);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
        gl.bindVertexArray(null);
    }

    _createPickTarget(w, h) {
        const gl = this.gl;
        if (this._pick) {
            gl.deleteFramebuffer(this._pick.fbo);
            gl.deleteRenderbuffer(this._pick.color);
            gl.deleteRenderbuffer(this._pick.depth);
        }
        const fbo = gl.createFramebuffer();
        const color = gl.createRenderbuffer();
        const depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this._pick = { fbo, color, depth, w, h };
    }

    _bindAttrib(data, location, size) {
        const gl = this.gl;
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    }

    async _loadText(url) {
        const res = await fetch(url);
        if (!res.ok) {
            throw new Error(`Failed to load ${url} (HTTP ${res.status})`);
        }
        return res.text();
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
