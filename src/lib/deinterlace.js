// Experimental "bob" deinterlacer: shows each field of an interlaced frame on its own, so a 25/30 fps
// analog capture moves like 50/60 fps (at half the vertical detail per picture). WebGL, one texture upload
// per frame, two draws per frame.

const VS = `attribute vec2 p; varying vec2 uv;
void main() { uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

// Rows of the shown field are copied; the other field's rows are the average of their neighbours.
const FS = `precision mediump float; varying vec2 uv;
uniform sampler2D tex; uniform float rows; uniform float field;
void main() {
  float r = floor(uv.y * rows);
  if (mod(r, 2.0) == field) { gl_FragColor = texture2D(tex, uv); return; }
  float d = 1.0 / rows;
  gl_FragColor = 0.5 * (texture2D(tex, vec2(uv.x, uv.y - d)) + texture2D(tex, vec2(uv.x, uv.y + d)));
}`;

export function createDeinterlacer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, desynchronized: true });
  if (!gl) return null;

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram();
  const vs = sh(gl.VERTEX_SHADER, VS);
  const fs = sh(gl.FRAGMENT_SHADER, FS);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs); // freed together with the program
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const buf = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const uRows = gl.getUniformLocation(prog, 'rows');
  const uField = gl.getUniformLocation(prog, 'field');

  function draw(field) {
    gl.uniform1f(uField, field);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Follows the video frame by frame: first field at once, second half a frame period later.
  function run(video, topFirst) {
    let id;
    let second;
    let last = 0;
    let period = 40; // ms, refined from the real frame spacing
    const onFrame = (now) => {
      if (last) period = period * 0.9 + Math.min(Math.max(now - last, 10), 100) * 0.1;
      last = now;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w && h) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
        gl.uniform1f(uRows, h);
        const first = topFirst ? 0 : 1;
        draw(first);
        clearTimeout(second);
        second = setTimeout(() => draw(1 - first), period / 2);
      }
      id = video.requestVideoFrameCallback(onFrame);
    };
    id = video.requestVideoFrameCallback(onFrame);
    return () => {
      video.cancelVideoFrameCallback(id);
      clearTimeout(second);
    };
  }

  // Frees the GPU objects and the context itself (browsers cap the number of live contexts).
  function destroy() {
    gl.deleteTexture(tex);
    gl.deleteBuffer(buf);
    gl.deleteProgram(prog);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  return { run, destroy };
}

export function deinterlaceSupported() {
  return 'requestVideoFrameCallback' in HTMLVideoElement.prototype && !!document.createElement('canvas').getContext('webgl');
}
