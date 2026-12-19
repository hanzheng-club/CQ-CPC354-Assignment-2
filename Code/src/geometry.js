// Mesh builders: every part of the scene is an instance of one of these symbols.

// Helper: builds a unit cube (-0.5..0.5) with strict CCW winding
export function buildUnitCube() {
    const positions = [], normals = [], uvs = [];
    const faces = [
        { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] }, // Front
        { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] }, // Back
        { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] }, // Top
        { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] }, // Bottom
        { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] }, // Right
        { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] }  // Left
    ];
    const quadUV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const idx = [0, 1, 2, 0, 2, 3];

    for (const f of faces) {
        for (const i of idx) {
            positions.push(...f.v[i]);
            normals.push(...f.n);
            uvs.push(...quadUV[i]);
        }
    }
    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: new Float32Array(uvs)
    };
}

// Helper: size x size floor quad at y = 0 with +Y normal (CCW)
export function buildFloorQuad(size = 10) {
    const h = size / 2;
    return {
        positions: new Float32Array([
            -h, 0, h, h, 0, h, h, 0, -h,
            -h, 0, h, h, 0, -h, -h, 0, -h
        ]),
        normals: new Float32Array([
            0, 1, 0, 0, 1, 0, 0, 1, 0,
            0, 1, 0, 0, 1, 0, 0, 1, 0
        ]),
        uvs: new Float32Array([
            0, 0, 1, 0, 1, 1,
            0, 0, 1, 1, 0, 1
        ])
    };
}

export function buildRockMesh(latBands = 24, lonBands = 32) {
    const positions = [], normals = [], uvs = [];
    const grid = [];
    const normGrid = [];

    for (let lat = 0; lat <= latBands; lat++) {
        grid[lat] = [];
        normGrid[lat] = [];
        for (let lon = 0; lon <= lonBands; lon++) {
            const theta = (lat / latBands) * Math.PI;
            const phi = ((lon % lonBands) / lonBands) * Math.PI * 2;
            const nx = Math.sin(theta) * Math.cos(phi);
            const ny = Math.cos(theta);
            const nz = Math.sin(theta) * Math.sin(phi);

            const bump =
                0.06 * Math.sin(nx * 3.5 + ny * 2.8) +
                0.04 * Math.cos(ny * 4.5 - nz * 3.9) +
                0.03 * Math.sin(nz * 5.2 + nx * 2.4);
            const r = 0.50 + bump;

            grid[lat][lon] = {
                pos: [nx * r, ny * r * 0.85, nz * r],
                uv: [lon / lonBands, lat / latBands]
            };
            if (lon < lonBands) normGrid[lat][lon] = [0, 0, 0];
        }
    }

    const normIdx = (lat, lon) => (lat === 0 || lat === latBands) ? 0 : (lon % lonBands);

    // 1. Accumulate area-weighted face normals onto shared vertices (smooth shading)
    function addFaceNormal(la, loA, lb, loB, lc, loC) {
        const a = grid[la][loA].pos;
        const b = grid[lb][loB].pos;
        const c = grid[lc][loC].pos;
        const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
        const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;

        for (const [lt, ln] of [[la, loA], [lb, loB], [lc, loC]]) {
            const n = normGrid[lt][normIdx(lt, ln)];
            n[0] += nx; n[1] += ny; n[2] += nz;
        }
    }

    for (let lat = 0; lat < latBands; lat++) {
        for (let lon = 0; lon < lonBands; lon++) {
            addFaceNormal(lat, lon, lat, lon + 1, lat + 1, lon);
            addFaceNormal(lat, lon + 1, lat + 1, lon + 1, lat + 1, lon);
        }
    }

    // 2. Normalize all shared vertex normals
    for (let lat = 0; lat <= latBands; lat++) {
        for (let lon = 0; lon < lonBands; lon++) {
            const n = normGrid[lat][lon];
            const len = Math.hypot(n[0], n[1], n[2]);
            if (len > 1e-6) {
                n[0] /= len; n[1] /= len; n[2] /= len;
            } else {
                n[0] = 0; n[1] = lat === 0 ? 1 : -1; n[2] = 0;
            }
        }
    }

    // 3. Emit triangles using smooth per-vertex normals
    function emitTri(la, loA, lb, loB, lc, loC) {
        for (const [lt, ln] of [[la, loA], [lb, loB], [lc, loC]]) {
            const v = grid[lt][ln];
            const n = normGrid[lt][normIdx(lt, ln)];
            positions.push(...v.pos);
            normals.push(...n);
            uvs.push(...v.uv);
        }
    }

    for (let lat = 0; lat < latBands; lat++) {
        for (let lon = 0; lon < lonBands; lon++) {
            emitTri(lat, lon, lat, lon + 1, lat + 1, lon);
            emitTri(lat, lon + 1, lat + 1, lon + 1, lat + 1, lon);
        }
    }

    return {
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        uvs: new Float32Array(uvs)
    };
}
