// Petites aides WebGL2 : programmes, textures, cibles de rendu.
const TRIANGLE = `#version 300 es
precision highp float;
uniform vec3 uR0, uRx, uRy;
out vec2 vUV; out vec3 vRayon;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
  vUV = p * 0.5 + 0.5; vRayon = uR0 + p.x * uRx + p.y * uRy;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export class GL {
  constructor(gl) {
    this.gl = gl;
    this.flottant = !!gl.getExtension("EXT_color_buffer_float");
    this.demi = this.flottant || !!gl.getExtension("EXT_color_buffer_half_float");
    gl.getExtension("OES_texture_float_linear");
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.vide = gl.createVertexArray();
    this.fbo = gl.createFramebuffer();
  }

  programme(fragment, sommet = TRIANGLE) {
    const { gl } = this, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, sommet], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(s) || "", n = +(/0:(\d+)/.exec(log)?.[1] || 0);
        throw new Error("Nuanceur : " + log.trim() + "\n" + src.split("\n").slice(Math.max(0, n - 3), n + 2).join("\n"));
      }
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("Programme : " + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    let unite = 0;
    gl.useProgram(p);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i), nom = a.name.replace(/\[0\]$/, ""), ou = gl.getUniformLocation(p, a.name);
      const echant = [gl.SAMPLER_2D, gl.SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D, gl.SAMPLER_3D].includes(a.type);
      u[nom] = { ou, type: a.type, unite: echant ? unite : -1, taille: a.size };
      if (echant) gl.uniform1i(ou, unite++);
    }
    return { p, u };
  }

  /** Lance un programme plein cadre (ou un maillage) avec ses réglages. */
  regler(prog, valeurs) {
    const { gl } = this;
    gl.useProgram(prog.p);
    for (const nom in valeurs) {
      const u = prog.u[nom], v = valeurs[nom];
      if (!u) continue;
      switch (u.type) {
        case gl.SAMPLER_2D: case gl.UNSIGNED_INT_SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + u.unite); gl.bindTexture(gl.TEXTURE_2D, v?.tex ?? v); break;
        case gl.SAMPLER_2D_ARRAY: gl.activeTexture(gl.TEXTURE0 + u.unite); gl.bindTexture(gl.TEXTURE_2D_ARRAY, v?.tex ?? v); break;
        case gl.SAMPLER_3D: gl.activeTexture(gl.TEXTURE0 + u.unite); gl.bindTexture(gl.TEXTURE_3D, v?.tex ?? v); break;
        case gl.FLOAT: gl.uniform1f(u.ou, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.ou, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.ou, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.ou, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.ou, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.ou, false, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.ou, false, v); break;
        default: throw new Error("type inconnu pour " + nom);
      }
    }
  }

  passe(prog, valeurs, cible, vp) {
    const { gl } = this;
    this.cible(cible, vp);
    this.regler(prog, valeurs);
    gl.bindVertexArray(this.vide);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** cible : { tex | texs, l, h } fabriquée ici, ou { fbo, l, h } venue d'ailleurs (écran, WebXR). */
  cible(c, vp) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo === undefined ? null : c.fbo);
    const v = vp || [0, 0, c.l, c.h];
    gl.viewport(v[0], v[1], v[2], v[3]);
  }

  texture(l, h, format, o = {}) {
    const { gl } = this, tex = gl.createTexture(), F = this.format(format);
    const T = o.couches ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, niveaux = o.mips ? Math.floor(Math.log2(Math.max(l, h))) + 1 : 1;
    gl.bindTexture(T, tex);
    if (o.couches) gl.texStorage3D(T, niveaux, F.interne, l, h, o.couches); else gl.texStorage2D(T, niveaux, F.interne, l, h);
    const lisse = o.lisse !== false;
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : lisse ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, lisse ? gl.LINEAR : gl.NEAREST);
    const w = o.repete ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, w); gl.texParameteri(T, gl.TEXTURE_WRAP_T, w);
    if (o.mips && this.aniso) gl.texParameterf(T, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return { tex, l, h, F, couches: o.couches || 0, mips: !!o.mips, T };
  }

  /** Petit volume (un nombre par case), lu avec adoucissement ; un second niveau, deux fois plus gros, pour lire large. */
  volume(l, h, p, octets) {
    const { gl } = this, tex = gl.createTexture(), T = gl.TEXTURE_3D; gl.bindTexture(T, tex); gl.texStorage3D(T, Math.max(l, h, p) > 1 ? 2 : 1, gl.R8, l, h, p); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); for (const n of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(T, n, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage3D(T, 0, 0, 0, 0, l, h, p, gl.RED, gl.UNSIGNED_BYTE, octets); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.generateMipmap(T); return { tex, l, h, p, T };
  }

  format(f) {
    const { gl } = this;
    return {
      rgba8: { interne: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE },
      rg8: { interne: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE },
      r8: { interne: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE },
      rgba16f: { interne: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT },
      rg16f: { interne: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT },
      r16f: { interne: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT },
      rgba32f: { interne: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT },
    }[f];
  }

  /** Cible de rendu ; plusieurs formats = plusieurs sorties. */
  rendu(l, h, formats, o = {}) {
    const { gl } = this, liste = [formats].flat(), fbo = gl.createFramebuffer();
    const texs = liste.map((f) => this.texture(l, h, f, o));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t.tex, 0));
    if (liste.length > 1) gl.drawBuffers(liste.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    let z = null;
    if (o.z) {
      z = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, z);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, l, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error("Cible de rendu refusée : " + liste.join(", "));
    return { fbo, texs, tex: texs[0].tex, l, h, z, mips: o.mips, T: gl.TEXTURE_2D };
  }

  /** Cible sur une couche d'un tableau de textures. */
  couche(t, i) {
    const { gl } = this, fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t.tex, 0, i);
    return { fbo, l: t.l, h: t.h };
  }

  mips(t) { const { gl } = this; gl.bindTexture(t.T, t.tex); gl.generateMipmap(t.T); }

  effacer(c, couleur = [0, 0, 0, 0]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo); gl.clearColor(...couleur); gl.clear(gl.COLOR_BUFFER_BIT);
  }

  liberer(...choses) {
    const { gl } = this;
    for (const c of choses) if (c) {
      if (c.texs) c.texs.forEach((t) => gl.deleteTexture(t.tex)); else if (c.tex) gl.deleteTexture(c.tex);
      if (c.fbo) gl.deleteFramebuffer(c.fbo);
      if (c.z) gl.deleteRenderbuffer(c.z);
    }
  }
}
