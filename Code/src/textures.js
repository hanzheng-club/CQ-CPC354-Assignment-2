/**
 * Uploads an HTMLCanvasElement as a WebGL 2.0 2D texture with mipmaps.
 */
function uploadCanvasTexture(gl, canvas, wrapMode) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapMode);
    // Trilinear filtering prevents shimmering on the floor at grazing angles
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
}

/**
 * Procedural 256x256 industrial tile texture for the floor (uses REPEAT).
 */
export function createFloorTexture(gl) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Alternating light/dark tiles
    const half = size / 2;
    ctx.fillStyle = '#c8cdd4';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#9aa2ad';
    ctx.fillRect(0, 0, half, half);
    ctx.fillRect(half, half, half, half);

    // Grout lines
    ctx.strokeStyle = '#474f59';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, size, size);
    ctx.beginPath();
    ctx.moveTo(half, 0); ctx.lineTo(half, size);
    ctx.moveTo(0, half); ctx.lineTo(size, half);
    ctx.stroke();

    return uploadCanvasTexture(gl, canvas, gl.REPEAT);
}

/**
 * Procedural 256x256 wooden crate texture for the pickable object.
 */
export function createCrateTexture(gl) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Base wood colour
    ctx.fillStyle = '#9b6434';
    ctx.fillRect(0, 0, size, size);

    // Horizontal wood planks
    ctx.strokeStyle = '#5c3718';
    ctx.lineWidth = 4;
    for (let y = 32; y < size; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
    }

    // Diagonal brace
    ctx.strokeStyle = '#7a4a22';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(24, 24);
    ctx.lineTo(size - 24, size - 24);
    ctx.stroke();

    // Outer frame border
    ctx.strokeStyle = '#6b3e1b';
    ctx.lineWidth = 26;
    ctx.strokeRect(13, 13, size - 26, size - 26);

    return uploadCanvasTexture(gl, canvas, gl.CLAMP_TO_EDGE);
}