// GLSL for the renderer. Materials and lighting are tuned for one thing: wet, living tissue.

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
`;

/** Shared frame uniforms, fog, light, pulse wave and noise. */
const COMMON = `
uniform vec3 uCam; uniform float uTime; uniform float uPulseNow; uniform float uStress; uniform float uGore;
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uFogLo; uniform vec3 uFogHi; uniform float uFogD;
uniform vec3 uLamp; uniform vec3 uLampDir; uniform float uTide; uniform float uCrown;
uniform sampler2D uPulse;
const float PI=3.14159265;
uniform float uAxisK;
vec2 axisAt(float y){ float w=smoothstep(6.,40.,y)*smoothstep(558.,508.,y); return vec2(sin(y*.023+uAxisK)*3.2,cos(y*.019+uAxisK*1.7)*3.)*w; }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
 return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
/** Arterial pressure as it arrives at height y: the beat really does travel down the body. */
float pulseAt(float y){ return texture(uPulse,vec2((abs(y-404.)/150./.033333+.5)/128.,.5)).r; }
vec3 fogColor(vec3 d){ float t=smoothstep(-.75,1.,d.y); vec3 c=mix(uFogLo,uFogHi,t*t);
 c+=uKeyCol*pow(max(dot(d,uKeyDir),0.),10.)*.16*(.5+uCrown); return c; }
vec3 fog(vec3 c, vec3 p){ vec3 v=p-uCam; float d=length(v); vec3 dir=v/max(d,1e-4);
 float dens=uFogD*(1.+1.1*smoothstep(8.,-38.,p.y-uCam.y)); float f=1.-exp(-pow(d*dens,1.35));
 return mix(c,fogColor(dir),clamp(f,0.,1.)); }
/** The inside of a body is lit by what leaks through it: a warm softbox above, dark blood below. */
vec3 env(vec3 r,float rough){ float t=r.y*.5+.5; vec3 c=mix(uFogLo*.7,uFogHi*1.5,smoothstep(.15,1.,t));
 float box=smoothstep(.55+.3*rough,.98,dot(r,uKeyDir)); c+=uKeyCol*box*mix(1.7,.35,rough);
 float strip=smoothstep(.10+rough*.2,.0,abs(r.y-.22-.1*sin(atan(r.x,r.z)*3.)))*.22; c+=uFogHi*strip*(1.-rough); return c; }
`;

const SHADOW = `
uniform sampler2DShadow uShadow; uniform mat4 uShadowM;
float shadow(vec3 p, vec3 n){ vec4 q=uShadowM*vec4(p+n*.09,1.); vec3 s=q.xyz*.5+.5;
 if(any(lessThan(s.xy,vec2(.002)))||any(greaterThan(s.xy,vec2(.998)))||s.z>1.) return 1.;
 float a=hash(gl_FragCoord.xy)*6.283, c=cos(a), sn=sin(a), o=0.; mat2 R=mat2(c,sn,-sn,c); s.z-=.0009;
 const vec2 k[8]=vec2[](vec2(.35,.1),vec2(-.4,.45),vec2(.1,-.75),vec2(-.85,-.2),vec2(.8,.6),vec2(.65,-.65),vec2(-.3,.95),vec2(-.7,-.75));
 for(int i=0;i<8;i++) o+=texture(uShadow,vec3(s.xy+R*k[i]*.0034,s.z)); o*=.125;
 float e=max(abs(q.x),abs(q.y)); return mix(o,1.,smoothstep(.8,.99,e)); }
`;

/** Lighting for anything organic. `film` is the depth of blood on the surface. */
const LIGHT = `
float ggx(float nh,float r){ float a=r*r, a2=a*a, d=nh*nh*(a2-1.)+1.; return a2/(PI*d*d); }
float smithV(float nv,float nl,float r){ float k=(r+1.); k=k*k*.125; return .25/((nv*(1.-k)+k)*(nl*(1.-k)+k)); }
vec3 lit(vec3 P,vec3 N,vec3 NS,vec3 alb,vec3 sss,float rough,float ao,float thin,float film){
 vec3 V=normalize(uCam-P); float nv=max(dot(N,V),.04); float pl=pulseAt(P.y);
 float rad=length(P.xz-axisAt(P.y)); float col=mix(1.,.34,smoothstep(8.,20.,rad)*(1.-uCrown)); float sh=shadow(P,NS)*col;
 // Key: wrapped diffuse with a red-shifted terminator, so shadows bleed.
 float nl=dot(N,uKeyDir); vec3 wrap=smoothstep(vec3(-.55,-.22,-.18),vec3(1.),vec3(nl)); wrap*=wrap*.35+.65;
 vec3 c=alb*wrap*uKeyCol*mix(vec3(.20,.045,.04),vec3(1.),sh);
 // Light pushed through thin tissue from behind.
 float back=pow(clamp(dot(V,-normalize(uKeyDir+N*.45)),0.,1.),3.)*thin; c+=sss*uKeyCol*(back*1.6+thin*.10)*mix(.35,1.,sh);
 // Ambient from the cavity itself.
 vec3 amb=mix(uFogLo*1.25,uFogHi*1.15,N.y*.5+.5); c+=alb*amb*ao*1.25+sss*amb*.22*ao;
 // Headlamp.
 vec3 L=uLamp-P; float ld=length(L); L/=max(ld,1e-3); float cone=smoothstep(.62,.93,dot(-L,uLampDir))+.10;
 float fall=cone/(1.+ld*ld*.030)*smoothstep(34.,10.,ld); vec3 lc=vec3(1.,.93,.86)*2.1*fall; float nh2=dot(N,L);
 c+=alb*lc*smoothstep(-.3,1.,nh2)*ao+sss*lc*.16*smoothstep(-.8,.4,nh2);
 // The pulse wave flushes the tissue as it passes.
 c+=sss*max(pl,0.)*.055*(.5+uStress*1.3)*(.4+.6*ao);
 // Two specular lobes: the tissue, and the wet film over it.
 vec3 H=normalize(V+uKeyDir); float nh=max(dot(N,H),0.), vh=max(dot(V,H),0.); float nlp=max(nl,0.);
 float fr=.04+.96*pow(1.-vh,5.); float s=ggx(nh,rough)*smithV(nv,max(nlp,.02),rough)*fr*nlp;
 vec3 H2=normalize(V+L); float nhl=max(dot(N,H2),0.); float s2=ggx(nhl,max(rough,.12))*smithV(nv,max(nh2,.02),rough)*.045*max(nh2,0.);
 float fe=.04+.96*pow(1.-nv,5.); vec3 R=reflect(-V,N); float g=1.-rough;
 c+=min(s,9.)*uKeyCol*sh+min(s2,7.)*lc+env(R,rough)*fe*(g*g)*(.35+.65*ao)*mix(.55,1.,sh);
 if(film>.01){ float rf=.13; float cc=ggx(max(dot(NS,H),0.),rf)*smithV(nv,max(dot(NS,uKeyDir),.02),rf)*fr*max(dot(NS,uKeyDir),0.);
  float cl=ggx(max(dot(NS,H2),0.),rf)*.05*max(dot(NS,L),0.); vec3 R2=reflect(-V,NS); float fc=.04+.96*pow(1.-max(dot(NS,V),0.),5.);
  c+=film*(min(cc,12.)*uKeyCol*sh+min(cl,8.)*lc+env(R2,.12)*fc*(.4+.6*ao)); }
 return c; }
`;

/** Two-plane texture projection with matching normal perturbation. */
const TISSUE = `
uniform sampler2D uTissue, uGradA, uGradB, uFilm;
struct Tex{ vec4 v; vec3 g; };
Tex tissue(vec3 p, vec3 n, vec4 w, float side){ vec3 a=abs(n); a=pow(a,vec3(5.)); a/=a.x+a.y+a.z; Tex t; t.v=vec4(0); t.g=vec3(0);
 if(a.x>.06){ vec2 u=mix(p.zy,p.yz,side); vec4 A=texture(uGradA,u)-.5,B=texture(uGradB,u)-.5; vec2 d=A.xy*w.x+A.zw*w.y+B.xy*w.z+B.zw*w.w; d=mix(d,d.yx,side); t.v+=texture(uTissue,u)*a.x; t.g+=vec3(0,d.y,d.x)*a.x; }
 if(a.y>.06){ vec2 u=p.zx; vec4 A=texture(uGradA,u)-.5,B=texture(uGradB,u)-.5; vec2 d=A.xy*w.x+A.zw*w.y+B.xy*w.z+B.zw*w.w; t.v+=texture(uTissue,u)*a.y; t.g+=vec3(d.y,0,d.x)*a.y; }
 if(a.z>.06){ vec2 u=mix(p.xy,p.yx,side); vec4 A=texture(uGradA,u)-.5,B=texture(uGradB,u)-.5; vec2 d=A.xy*w.x+A.zw*w.y+B.xy*w.z+B.zw*w.w; d=mix(d,d.yx,side); t.v+=texture(uTissue,u)*a.z; t.g+=vec3(d.x,d.y,0)*a.z; }
 return t; }
struct Mat{ vec3 a; vec3 b; vec3 s; float rough; float bump; vec4 w; float scale; float side; float veins; };
Mat mk(vec3 a,vec3 b,vec3 s,float r,float bump,vec4 w,float sc,float side,float v){ return Mat(a,b,s,r,bump,w,sc,side,v); }
Mat material(int k){
 vec3 blood=vec3(.42,.015,.012);
 if(k==21) return mk(vec3(.74,.69,.58),vec3(.42,.27,.19),vec3(.42,.14,.07),.36,.6,vec4(.35,.25,.35,.30),.16,0.,.45);
 if(k==0||k==22) return mk(vec3(.80,.70,.55),vec3(.50,.27,.17),vec3(.55,.16,.07),.42,.55,vec4(.5,.25,.0,.55),.30,1.,.25);
 if(k==1) return mk(vec3(.76,.65,.50),vec3(.46,.22,.14),vec3(.5,.14,.06),.46,.7,vec4(.7,.5,.0,.2),.36,0.,.3);
 if(k==2) return mk(vec3(.68,.72,.74),vec3(.42,.44,.52),vec3(.30,.30,.36),.20,.35,vec4(.6,.1,.1,.5),.30,0.,.35);
 if(k==3) return mk(vec3(.62,.10,.075),vec3(.27,.018,.016),vec3(.75,.06,.03),.34,1.2,vec4(.2,.0,.1,1.3),.28,1.,.35);
 if(k==4) return mk(vec3(.90,.62,.20),vec3(.66,.27,.08),vec3(.85,.34,.06),.26,1.0,vec4(.4,1.1,.2,.0),.34,0.,.7);
 if(k==5) return mk(vec3(.70,.035,.025),vec3(.34,.008,.008),vec3(.95,.05,.03),.24,.25,vec4(.6,.2,.0,.0),.30,0.,.0);
 if(k==6) return mk(vec3(.90,.70,.60),vec3(.72,.24,.18),vec3(.95,.25,.12),.22,.45,vec4(.3,.0,.6,.6),.26,0.,.9);
 if(k==7) return mk(vec3(.84,.42,.34),vec3(.56,.13,.12),vec3(.9,.20,.10),.20,.65,vec4(.7,.0,.8,.35),.22,1.,1.);
 if(k==8||k==17) return mk(vec3(.92,.50,.47),vec3(.60,.16,.17),vec3(1.,.28,.20),.27,1.0,vec4(.2,1.2,.4,.0),k==17?.45:.55,0.,.8);
 if(k==9) return mk(vec3(.82,.80,.76),vec3(.60,.38,.36),vec3(.55,.35,.30),.22,.4,vec4(.6,.2,.3,.0),.3,0.,.5);
 if(k==10) return mk(vec3(.80,.55,.52),vec3(.48,.15,.18),vec3(.9,.25,.22),.24,.6,vec4(.6,.1,.9,.0),.24,0.,1.);
 if(k==11) return mk(vec3(.66,.60,.72),vec3(.30,.18,.40),vec3(.45,.35,.9),.26,.6,vec4(.7,.4,.5,.0),.3,0.,.6);
 if(k==12) return mk(vec3(.17,.012,.012),vec3(.05,.003,.004),vec3(.3,.01,.01),.38,1.5,vec4(1.2,.9,.0,.2),.45,0.,.0);
 if(k==13) return mk(vec3(.50,.085,.065),vec3(.24,.02,.022),vec3(.7,.06,.04),.18,.35,vec4(.6,.1,.8,.0),.16,0.,.8);
 if(k==14) return mk(vec3(.40,.075,.045),vec3(.18,.018,.016),vec3(.55,.05,.03),.15,.4,vec4(.5,.5,.3,.0),.2,0.,.35);
 if(k==15) return mk(vec3(.82,.40,.33),vec3(.52,.12,.10),vec3(.85,.18,.10),.20,.6,vec4(.8,.0,.9,.4),.14,1.,1.);
 if(k==16) return mk(vec3(.60,.075,.05),vec3(.26,.016,.014),vec3(.9,.06,.03),.20,.8,vec4(.5,.0,.7,.9),.11,1.,.9);
 if(k==18) return mk(vec3(.92,.88,.76),vec3(.70,.52,.30),vec3(.6,.42,.25),.14,.25,vec4(.7,.0,.0,.3),.22,1.,.0);
 if(k==19) return mk(vec3(.93,.88,.84),vec3(.80,.50,.44),vec3(.7,.3,.22),.06,.10,vec4(.3,.0,.6,.0),.16,0.,1.);
 if(k==20) return mk(vec3(.72,.60,.46),vec3(.44,.20,.13),vec3(.5,.14,.06),.44,.9,vec4(.9,.6,.2,.2),.22,0.,.5);
 if(k==23) return mk(vec3(.92,.80,.50),vec3(.60,.38,.20),vec3(.8,.5,.2),.24,.6,vec4(.2,.0,.3,.9),.4,0.,.4);
 if(k==24||k==26) return mk(vec3(.60,.075,.06),vec3(.20,.008,.010),vec3(.9,.05,.03),.17,1.0,vec4(.9,.2,.3,.6),.34,0.,.4);
 if(k==25) return mk(vec3(.88,.44,.38),vec3(.58,.13,.13),vec3(1.,.24,.14),.20,.5,vec4(.5,.3,.5,.0),.3,0.,.8);
 if(k==27) return mk(vec3(.80,.32,.30),vec3(.46,.08,.09),vec3(.95,.16,.10),.22,1.2,vec4(.3,1.3,.2,.0),.55,0.,.3);
 // Cavity walls, one per zone.
 if(k==100) return mk(vec3(.70,.36,.22),vec3(.36,.075,.045),vec3(.8,.14,.05),.34,1.,vec4(.7,.8,.5,.0),.11,0.,.7);
 if(k==101||k==103) return mk(vec3(.56,.075,.058),vec3(.22,.012,.012),vec3(.8,.05,.025),.30,1.3,vec4(.3,.0,.2,1.4),.12,0.,.35);
 if(k==102) return mk(vec3(.66,.52,.48),vec3(.38,.17,.17),vec3(.6,.22,.18),.22,.7,vec4(.7,.1,.6,.5),.10,0.,.8);
 if(k==104) return mk(vec3(.80,.38,.30),vec3(.46,.09,.085),vec3(.95,.18,.09),.20,.9,vec4(.6,.5,.9,.0),.12,0.,1.);
 if(k==105) return mk(vec3(.58,.17,.11),vec3(.28,.03,.028),vec3(.8,.10,.04),.20,.9,vec4(.8,.3,.9,.2),.10,0.,1.);
 if(k==106) return mk(vec3(.90,.46,.43),vec3(.58,.14,.15),vec3(1.,.26,.18),.27,1.1,vec4(.3,1.4,.5,.0),.20,0.,.8);
 if(k==107) return mk(vec3(.58,.06,.045),vec3(.24,.010,.010),vec3(1.,.05,.025),.20,1.1,vec4(.5,.0,.9,1.),.09,0.,.9);
 if(k==108) return mk(vec3(.76,.36,.34),vec3(.42,.09,.10),vec3(.9,.18,.13),.17,.7,vec4(.6,.2,.8,.2),.12,0.,1.);
 return mk(vec3(.72,.46,.48),vec3(.38,.12,.18),vec3(.9,.22,.26),.22,.8,vec4(.6,.2,1.,.0),.10,0.,1.);
}
/** Blood film depth on the cavity at a world point, from the thin-film solver. */
vec2 filmUV(vec3 p){ vec2 ax=axisAt(p.y); return vec2(atan(p.x-ax.x,p.z-ax.y)/6.2831853, p.y/40.); }
`;

export const partVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aX;
layout(location=3) in vec4 iA; layout(location=4) in vec4 iX; layout(location=5) in vec4 iY; layout(location=6) in vec4 iZ;
uniform mat4 uVP; uniform int uKind; uniform float uTime,uPeri; uniform vec4 uHeart; uniform float uPulseNow;
out vec3 vP,vN,vL,vLN; out vec2 vX; flat out vec4 vI; flat out float vStep;
void main(){ vec3 p=aP,n=aN;
 if(uKind==7){ // peristalsis: a ring of contraction with a bolus pushed ahead of it
  float sx=length(iX.xyz); float w=fract(p.x*sx*.22-uPeri+iX.w); float sq=smoothstep(.0,.12,w)*(1.-smoothstep(.16,.42,w)); float bo=smoothstep(.35,.55,w)*(1.-smoothstep(.55,.85,w));
  vec2 c=vec2(-.70,.10*sin(p.x*.8)); float tp=smoothstep(.02,-.25,p.y); p.yz=c+(p.yz-c)*(1.-.24*sq*tp+.09*bo*tp); }
 else if(uKind==16){ // the four chambers, driven by the solved volumes
  vec3 q=p+vec3(0,.1,0); float v=smoothstep(.75,-.35,q.y); float a=smoothstep(.35,.75,q.y)*smoothstep(1.35,1.,q.y);
  float left=smoothstep(-.25,.45,q.x-q.z*.4); vec3 c=vec3(.25,-.2,.1); float s=mix(uHeart.y,uHeart.x,left);
  vec3 d=q-c; p-=d*v*s*.21; p.y+=v*s*.10*(1.+q.y*-.5); float tw=v*s*.28*(-q.y*.6); float cs=cos(tw),sn=sin(tw); p.xz=mat2(cs,sn,-sn,cs)*p.xz; n.xz=mat2(cs,sn,-sn,cs)*n.xz;
  float sa=mix(uHeart.w,uHeart.z,step(0.,q.x)); p-=(q-vec3(q.x>0.?.42:-.74,.75,-.2))*a*sa*.16; p+=n*smoothstep(1.,1.5,q.y)*uPulseNow*.028; }
 else if(uKind==25){ float h=smoothstep(-.7,.6,p.y); p.xz+=h*h*.17*vec2(sin(uTime*1.4+iA.w*30.+p.x*3.),cos(uTime*1.1+iA.w*20.+p.z*3.)); }
 else if(uKind==12){ p+=n*.02*sin(uTime*3.+p.x*5.); }
 else if(uKind==3){ p+=n*.012*sin(p.x*9.-uTime*7.+iA.w*9.)*step(1.02,length(iY.xyz)/max(length(iX.xyz),.001)); }
 vec3 sc=vec3(length(iX.xyz),length(iY.xyz),length(iZ.xyz)); vec3 w=iA.xyz+iX.xyz*p.x+iY.xyz*p.y+iZ.xyz*p.z;
 vP=w; vN=normalize(iX.xyz/(sc.x*sc.x)*n.x+iY.xyz/(sc.y*sc.y)*n.y+iZ.xyz/(sc.z*sc.z)*n.z);
 vL=p*sc; vLN=n; vX=aX; vI=vec4(iA.w,iX.w,iZ.w,sc.x); vStep=iY.w; gl_Position=uVP*vec4(w,1.); }`;

export const wallVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aX;
uniform mat4 uVP; uniform sampler2D uPulse; uniform float uBreath; out vec3 vP,vN,vL,vLN; out vec2 vX; flat out vec4 vI; flat out float vStep;
void main(){ float pl=texture(uPulse,vec2((abs(aP.y-404.)/150./.033333+.5)/128.,.5)).r;
 float lung=smoothstep(300.,330.,aP.y)*smoothstep(390.,360.,aP.y); vec3 w=aP-aN*(pl*.10+uBreath*lung*-.5);
 vP=w; vN=aN; vL=aP; vLN=aN; vX=aX; vI=vec4(0.); vStep=0.; gl_Position=uVP*vec4(w,1.); }`;

export const tissueFS = HEAD + COMMON + SHADOW + LIGHT + TISSUE + `
in vec3 vP,vN,vL,vLN; in vec2 vX; flat in vec4 vI; flat in float vStep; out vec4 o;
uniform int uKind; uniform vec4 uHeart;
uniform vec3 uFeet; uniform float uBeatReady; uniform sampler2D uRipple;
void main(){ vec3 N=normalize(vN), P=vP; int k=uKind; float zf=0.; Mat m;
 bool wall=k==100;
 if(wall){ // blend the two nearest zone materials
  float b[11]=float[](0.,42.,100.,142.,204.,262.,316.,372.,434.,486.,548.); int z=0; for(int i=1;i<10;i++) if(P.y>=b[i]) z=i;
  m=material(100+z); if(z<9){ float t=smoothstep(b[z+1]-9.,b[z+1]+1.,P.y+3.*(noise(P*.7)-.5)); if(t>0.){ Mat q=material(101+z); m.a=mix(m.a,q.a,t); m.b=mix(m.b,q.b,t); m.s=mix(m.s,q.s,t); m.rough=mix(m.rough,q.rough,t); m.w=mix(m.w,q.w,t); m.bump=mix(m.bump,q.bump,t); } } zf=float(z);
 } else m=material(k);
 float dist=length(uCam-P); if(!wall&&dist<1.5&&hash(gl_FragCoord.xy)>smoothstep(.35,1.5,dist)) discard; // melt out of the lens's way
 vec3 ln=normalize(wall?vN:vLN); vec3 lp=(vL+(wall?0.:vI.x*7.))*m.scale; Tex t=tissue(lp,ln,m.w,m.side); vec4 T=t.v;
 vec3 g=t.g; g-=ln*dot(g,ln);
 float near=1./(1.+dist*.02);
 // Perturb in local space, then carry the difference to world space through the vertex normal.
 vec3 wn; if(wall) wn=normalize(N-g*m.bump*2.1*near); else { vec3 q=normalize(ln-g*m.bump*2.1*near); vec3 dl=q-ln; vec3 up=abs(N.y)<.95?vec3(0,1,0):vec3(1,0,0); vec3 lu=abs(ln.y)<.95?vec3(0,1,0):vec3(1,0,0);
  vec3 tx=normalize(cross(up,N)),ty=cross(N,tx),lx=normalize(cross(lu,ln)),ly=cross(ln,lx); wn=normalize(N+tx*dot(dl,lx)+ty*dot(dl,ly)); }
 float cav=clamp(.5-vX.y*.5,0.,1.); float ao=vX.x*mix(.62,1.,smoothstep(.05,.7,dot(T,max(m.w,0.))/max(dot(m.w,vec4(1.)),.01)+.12));
 float h=clamp(T.x*.6+T.w*.45*m.w.w+T.y*.35*m.w.y,0.,1.4);
 vec3 alb=mix(m.b,m.a,clamp(h*1.05-.10+cav*.12,0.,1.)); alb*=.82+.36*noise(P*.9+vI.x*20.);
 vec3 art=vec3(.46,.02,.02), ven=vec3(.15,.05,.20); float pl=pulseAt(P.y); float which=smoothstep(.45,.55,noise(P*.6+9.));
 alb=mix(alb,mix(art,ven,which),T.z*m.veins*(.55+.25*pl)); float rough=m.rough; vec3 sss=m.s; float thin=.35; vec3 glow=vec3(0);
 if(k==5){ thin=.75; } else if(k==6||k==8||k==25||k==17){ thin=.8; } else if(k==4||k==7){ thin=.5; } else if(k==0||k==1||k==18||k==20||k==21){ thin=.12; }
 if(k==19){ // an eye: sclera, limbus, fibrous iris, a pupil that dilates with fear
  vec3 d=normalize(vL/vI.w+vec3(0,1.,0)); float a=acos(clamp(d.z,-1.,1.)); float an=atan(d.y,d.x); float pu=mix(.13,.27,uStress)+.012*sin(uTime*1.7+vI.x*9.);
  float fib=texture(uTissue,vec2(an*1.27,a*.7)).w; vec3 ic=mix(vec3(.10,.22,.26),vec3(.62,.40,.12),smoothstep(.46,.20,a))*(.45+1.1*fib); ic*=smoothstep(.52,.44,a)+.12; float iris=smoothstep(.52,.49,a); alb=mix(alb,ic,iris); alb*=1.-smoothstep(pu+.02,pu-.01,a)*.995;
  float inj=T.z*smoothstep(.55,1.5,a); alb=mix(alb,vec3(.55,.02,.02),inj*.85); rough=.05; wn=normalize(mix(N,wn,.3)); sss*=1.-iris; }
 if(k==11||k==23||(k==10)||(wall&&zf>8.5)){ // action potentials
  float s=(wall||k==10)?T.z:1.; float ph=(k==23)?vL.x*.35:length(vL)*(k==11?.55:.12)+P.y*.05; float id=(wall||k==10)?floor(P.y*.15)*.37:vI.x;
  float tt=uTime*(k==23?.9:.7)+id*13.; float cyc=floor(tt); float fire=step(.35,hash(vec2(cyc,id))); float x=fract(tt)*3.2-ph; float sp=exp(-x*x*22.)*fire;
  vec3 ec=mix(vec3(.25,.55,1.6),vec3(1.4,.9,2.2),hash(vec2(id,3.))); glow+=ec*sp*s*(k==23?1.3:2.4)*(.4+T.x); if(k==11) glow+=vec3(.12,.10,.35)*pow(1.-max(dot(N,normalize(uCam-P)),0.),2.); }
 if(k==16){ glow+=vec3(.9,.05,.02)*max(uHeart.x,0.)*.07*(.4+T.w); sss*=1.+uHeart.x*.5; }
 // --- Blood over everything -------------------------------------------------------------
 float gr=clamp(.22+uGore*.85+(P.y-uCam.y)*.0022,0.,2.); vec2 fu=filmUV(P); float film=0.; vec3 fn=N;
 float steep=1.-abs(N.y);
 if(wall||steep>.35){ vec4 f=texture(uFilm,fu); film=f.r*(wall?1.:smoothstep(.35,.8,steep)*.9); vec2 e=1./vec2(textureSize(uFilm,0)); float hx=texture(uFilm,fu+vec2(e.x,0)).r-texture(uFilm,fu-vec2(e.x,0)).r, hy=texture(uFilm,fu+vec2(0,e.y)).r-texture(uFilm,fu-vec2(0,e.y)).r;
  vec3 tx=normalize(vec3(N.z,0.,-N.x)+1e-4); fn=normalize(N-(wall?-1.:1.)*tx*hx*1.6*(wall?-1.:1.)-vec3(0,1,0)*hy*1.1); }
 // Pools on ledges, thresholded by the low spots of the tissue; they ripple with every drop.
 float up=smoothstep(.55,.92,N.y); if(up>0.&&!wall&&k!=5){ float lv=noise(P*vec3(1.1,.4,1.1)+vI.x*31.)*.75+.25*noise(P*3.7); float wetl=gr*.62+(k==12?.4:0.)-(k==18||k==19?.25:0.); float pool=smoothstep(1.02-wetl,1.10-wetl,lv+(1.-h)*.18+cav*.05*-1.)*up;
  vec2 q=P.xz*2.4; vec2 c=floor(q); vec2 rg=vec2(0); for(int i=0;i<4;i++){ vec2 cc=c+vec2(i&1,i>>1)-.5*vec2(1); float r0=hash(cc+vI.x*7.); float tt=uTime*(.55+.4*r0)+r0*9.; vec2 dp=q-(cc+.5+.35*vec2(hash(cc+floor(tt)),hash(cc.yx+floor(tt)+3.))); float r=length(dp), a=fract(tt); float ww=sin((r-a*1.6)*17.)*exp(-pow((r-a*1.6)*4.,2.))*(1.-a); rg+=dp/max(r,.05)*ww; }
  vec3 pn=normalize(vec3(rg.x*.16,1.,rg.y*.16)); fn=normalize(mix(fn,pn,pool)); film=max(film,pool*1.05); }
 // Everything near the tide line stays soaked.
 float line=smoothstep(2.6,.1,P.y-uTide+.5*(noise(P*2.)-.5)); film=max(film,line*.95);
 // Drying smears between the streams.
 float smear=smoothstep(.92-gr*.38,1.12-gr*.30,noise(P*vec3(1.4,.35,1.4)+3.)*.8+T.x*.45); alb=mix(alb,alb*vec3(.55,.09,.08)+vec3(.05,.001,.001),smear*.72*(k==19||k==5?.2:1.)); rough=mix(rough,.30,smear*.5);
 float fd=clamp(film,0.,1.6); float cover=smoothstep(.03,.30,fd); vec3 bl=mix(vec3(.44,.012,.010),vec3(.105,.0025,.0035),smoothstep(.2,1.25,fd)); alb=mix(alb,bl,cover); rough=mix(rough,.12,cover); sss=mix(sss,vec3(.62,.012,.008),cover); wn=normalize(mix(wn,fn,cover*.92));
 if(wall) alb*=.80; vec3 c=lit(P,wn,fn,alb,sss,clamp(rough,.05,1.),ao,thin*(1.-.55*cover),max(cover,.32+.3*uGore*.4)*(k==0||k==1||k==20||k==21?.55:1.)); c+=glow*(1.-.6*cover);
 // A soft contact shadow under the climber, readable even in the dark.
 if(!wall){ vec2 d=P.xz-uFeet.xz; float below=uFeet.y-P.y; float r=.34+max(below,0.)*.05; float s=smoothstep(r,r*.25,length(d))*step(-.35,below)*smoothstep(9.,.5,below)*up; c*=1.-.62*s; }
 o=vec4(fog(c,P),1.); }`;

export const vesselVS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aX; uniform mat4 uVP; uniform sampler2D uPulse; uniform float uArt;
out vec3 vP,vN; out float vA; void main(){ float pl=texture(uPulse,vec2((abs(aP.y-404.)/150./.033333+.5)/128.,.5)).r; vec3 p=aP+aN*(uArt>.5?.13*pl:.05*pl);
 vP=p; vN=aN; vA=aX.y; gl_Position=uVP*vec4(p,1.); }`;
/** Vessels are translucent: three depths of red cells stream inside at Poiseuille speeds. */
export const vesselFS = HEAD + COMMON + SHADOW + LIGHT + `
in vec3 vP,vN; in float vA; out vec4 o; uniform float uArt,uTravel,uGap; uniform sampler2D uTissue;
vec3 cells(vec2 u,float s){ vec2 q=u*vec2(9.,2.6); vec2 c=floor(q); float d=9.,id=0.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 b=c+vec2(i,j); b.x=mod(b.x,9.); float h=hash(b+s), h2=hash(b.yx+s*3.); vec2 r=q-(c+vec2(i,j)+.5+.34*(vec2(h,h2)-.5)*2.); float a=h*6.28+uTime*.8*(h2-.5); r=mat2(cos(a),sin(a),-sin(a),cos(a))*r; r.y*=1.+1.5*h2; float l=length(r); if(l<d){ d=l; id=h; } } float disc=smoothstep(.46,.36,d); float rim=smoothstep(.10,.34,d); return vec3(disc,rim,id); }
void main(){ float dc=length(uCam-vP); if(dc<3.2&&hash(gl_FragCoord.xy)>smoothstep(1.4,3.2,dc)) discard; vec3 N=normalize(vN),V=normalize(uCam-vP); float nv=max(dot(N,V),0.); vec3 blood=uArt>.5?vec3(.62,.025,.018):vec3(.26,.012,.045); vec3 c=blood*.24;
 for(int i=2;i>=0;i--){ float f=float(i); float sp=1.-.36*(1.-f*.5); vec2 u=vec2(vA+N.y*.02*f+f*.17,(vP.y*(uArt>.5&&vP.y<404.?-1.:1.)-uTravel*sp)*(1.-.12*f)*.62); vec3 q=cells(u,f*7.3+3.); vec3 rc=mix(uArt>.5?vec3(.88,.055,.035):vec3(.42,.02,.055),blood*.5,1.-q.y)*(.62+.5*q.z)*(1.-.24*f); c=mix(c,rc,q.x*(.9-.22*f)*smoothstep(.10,.5,nv)); }
 float wallv=texture(uTissue,vec2(vA*2.,vP.y*.12)).x; vec3 skin=uArt>.5?vec3(.74,.20,.15):vec3(.36,.16,.30); float fr=pow(1.-nv,2.2); vec3 alb=mix(c,skin*(.55+.6*wallv),.16+.70*fr); float pl=pulseAt(vP.y); if(uArt>.5) alb*=1.+.35*pl;
 vec3 col=lit(vP,N,N,alb,blood*1.5,.18,.9,.75,.8); o=vec4(fog(col,vP),1.); }`;

export const depthVS = partVS;
export const depthFS = HEAD + `void main(){}`;
export const capVS = HEAD + `layout(location=0) in vec3 aP; uniform mat4 uVP; uniform vec4 uA[13]; uniform vec4 uB[13];
void main(){ vec4 a=uA[gl_InstanceID],b=uB[gl_InstanceID]; vec3 d=b.xyz-a.xyz; float l=max(length(d),1e-3); vec3 y=d/l; vec3 x=normalize(cross(y,abs(y.y)<.9?vec3(0,1,0):vec3(1,0,0))),z=cross(x,y); float t=step(0.,aP.y); vec3 p=mix(a.xyz,b.xyz,t)+(x*aP.x+y*aP.y+z*aP.z)*mix(a.w,b.w,t); gl_Position=uVP*vec4(p,1.); }`;

/** The climber: a ray-marched blend of capsules, so limbs melt into each other like one body. */
export const heroVS = HEAD + `uniform mat4 uVP; uniform vec3 uMid; out vec3 vW; const vec3 c[8]=vec3[](vec3(-1,-1,-1),vec3(1,-1,-1),vec3(-1,1,-1),vec3(1,1,-1),vec3(-1,-1,1),vec3(1,-1,1),vec3(-1,1,1),vec3(1,1,1)); const int ix[36]=int[](0,2,1,1,2,3,4,5,6,5,7,6,0,1,4,1,5,4,2,6,3,3,6,7,0,4,2,2,4,6,1,3,5,3,7,5);
void main(){ vW=uMid+c[ix[gl_VertexID]]*vec3(1.25,1.3,1.25); gl_Position=uVP*vec4(vW,1.); }`;
export const heroFS = HEAD + COMMON + SHADOW + LIGHT + `
in vec3 vW; out vec4 o; uniform mat4 uVP; uniform vec3 uJ[16]; uniform vec3 uMid; uniform float uStain; uniform vec3 uFwd; uniform sampler2D uTissue;
float cap(vec3 p,vec3 a,vec3 b,float ra,float rb){ vec3 pa=p-a,ba=b-a; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.); return length(pa-ba*h)-mix(ra,rb,h); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec2 u2(vec2 a,vec2 b){ return a.x<b.x?a:b; }
vec2 map(vec3 p){
 vec3 up=normalize(uJ[1]-uJ[0]); vec3 r=normalize(cross(up,uFwd)), f=cross(r,up);
 float t=cap(p,uJ[0]+up*.02,uJ[1]+up*.03,.128,.158); t=smin(t,cap(p,uJ[4],uJ[5],.085,.085),.09); t=smin(t,cap(p,uJ[10],uJ[11],.095,.095),.08); t=smin(t,cap(p,uJ[1],uJ[2],.09,.062),.08);
 for(int s=0;s<2;s++){ t=smin(t,cap(p,uJ[4+s],uJ[6+s],.066,.052),.05); t=smin(t,cap(p,uJ[6+s],uJ[8+s],.054,.042),.03); t=smin(t,cap(p,uJ[10+s],uJ[12+s],.092,.066),.06); vec3 ft=uJ[14+s]; t=smin(t,cap(p,uJ[12+s],ft,.066,.052),.035); }
 float g=1e3; for(int s=0;s<2;s++){ g=min(g,length(p-uJ[8+s])-.056); vec3 ft=uJ[14+s]; g=min(g,cap(p,ft+vec3(0,-.01,0)-f*.045,ft+uFwd*.13+vec3(0,-.022,0),.062,.050)); }
 vec2 m=vec2(t,1.); m=u2(m,vec2(g,2.));
 vec3 bp=p-uJ[1]+f*.19+up*.03; vec3 bq=vec3(dot(bp,r),dot(bp,up),dot(bp,f)); vec3 tq=vec3(abs(bq.x)-.072,bq.y-clamp(bq.y,-.13,.11),bq.z); float pack=length(tq)-.066; pack=smin(pack,length(max(abs(bq-vec3(0,.02,.03))-vec3(.12,.12,.03),0.))-.02,.02); pack=min(pack,length(vec2(length(bq.xz-vec2(0.,-.02))-.05,bq.y-.20))-.014); m=u2(m,vec2(pack,3.));
 float hd=length(p-uJ[3])-.168; m.x=smin(m.x,hd,.03); if(hd<t-.005&&hd<pack) m.y=4.; float col=cap(p,uJ[2]-up*.01,uJ[2]+up*.015,.098,.098); m=u2(m,vec2(col,2.)); return m; }
void main(){ vec3 rd=normalize(vW-uCam); vec3 oc=uCam-uMid; float b=dot(oc,rd), c=dot(oc,oc)-1.9; float h=b*b-c; if(h<0.) discard; h=sqrt(h); float t=max(-b-h,.05),te=-b+h; vec2 m; bool hit=false;
 for(int i=0;i<64;i++){ m=map(uCam+rd*t); if(m.x<.0012*max(t*.4,1.)){ hit=true; break; } t+=m.x*.92; if(t>te) break; } if(!hit) discard;
 vec3 P=uCam+rd*t; vec2 e=vec2(.0018*max(1.,t*.25),-.0018*max(1.,t*.25)); vec3 N=normalize(e.xyy*map(P+e.xyy).x+e.yyx*map(P+e.yyx).x+e.yxy*map(P+e.yxy).x+e.xxx*map(P+e.xxx).x);
 vec3 up=normalize(uJ[1]-uJ[0]); vec3 hf=normalize(uJ[3]-uJ[2]); vec3 r=normalize(cross(hf,uFwd)), f=cross(r,hf);
 vec3 L=P-uMid; vec3 alb=vec3(.80,.81,.80); float rough=.46; vec3 glow=vec3(0); float seam=0.;
 // Seams and panel lines on the suit.
 float hh=dot(P-uJ[0],up); seam=smoothstep(.010,.004,abs(hh-.10))+smoothstep(.008,.003,abs(hh-.36));
 if(m.y<1.5){ alb*=1.-.55*seam; for(int s=0;s<2;s++){ float k=smoothstep(.085,.06,length(P-uJ[12+s])), q=smoothstep(.07,.05,length(P-uJ[6+s])); alb=mix(alb,vec3(.09,.095,.10),max(k,q)); } }
 else if(m.y<2.5){ alb=vec3(.075,.08,.085); rough=.36; }
 else if(m.y<3.5){ vec3 bp=P-uJ[1]+up*.03; float bx=dot(bp,cross(up,uFwd)), by=dot(bp,up); alb=mix(vec3(.70,.71,.70),vec3(.10,.10,.11),smoothstep(.012,.006,abs(abs(by)-.085))); rough=.30; float led=smoothstep(.016,.010,abs(bx))*smoothstep(.10,.09,abs(by)); glow+=vec3(2.6,2.9,3.1)*led*(.30+1.1*max(uPulseNow,0.)); }
 else { vec3 d=normalize(P-uJ[3]); float fr=dot(d,f), u=dot(d,hf), s=dot(d,r); float vis=smoothstep(.30,.36,fr)*smoothstep(-.52,-.45,u)*smoothstep(.55,.48,u); alb=mix(alb,vec3(.010,.012,.016),vis); rough=mix(rough,.05,vis);
  float lamp=smoothstep(.10,.06,length(vec2(s,u-.72)))*step(0.,fr); glow+=vec3(5.,4.7,4.3)*lamp; float rim=smoothstep(.03,.0,abs(vis-.5)*.1); alb*=1.-.4*rim*step(.01,vis)*step(vis,.99); }
 // Blood climbs the suit from the boots up, in smears and runs.
 float ht=clamp((P.y-min(uJ[14].y,uJ[15].y))/1.7,0.,1.); float n=texture(uTissue,L.xy*.55+L.z*.3).x*.6+texture(uTissue,vec2(L.x+L.z,L.y*.25)*1.1).w*.4; float amt=min(uStain,.80)*1.30-ht*.62-(m.y>3.5?.42:0.)-(m.y>2.5&&m.y<3.5?.12:0.); float bl=smoothstep(.62,.74,n+amt*.72); float wet=0.;
 if(m.y>3.5&&dot(normalize(P-uJ[3]),f)>.3) bl*=.45; alb=mix(alb,vec3(.33,.012,.010)*(.5+.7*n),bl); rough=mix(rough,.16,bl); wet=max(bl,.12+.25*uStain);
 float ao=clamp(.45+.55*map(P+N*.09).x/.09,0.,1.); vec3 col=lit(P,N,N,alb,vec3(.20,.05,.04)*(.3+bl),rough,ao,.10,wet);
 // Rim light keeps the climber readable against any background.
 float rim=pow(1.-max(dot(N,-rd),0.),3.5); col+=mix(uFogHi*2.,vec3(.62,.80,1.),.65)*rim*(.75)*(.55+.45*N.y); col+=glow; o=vec4(fog(col,P),1.); vec4 cp=uVP*vec4(P,1.); gl_FragDepth=cp.z/cp.w*.5+.5; }`;

export const seaVS = HEAD + `layout(location=0) in vec2 aP; uniform mat4 uVP; uniform sampler2D uSea; uniform float uTide,uTime; out vec3 vP; out vec2 vU;
void main(){ vec2 w=aP*23.; vU=(w)/48.+.5; float h=texture(uSea,vU).r; float s=.10*sin(w.x*.42+uTime*.7)+.08*sin(w.y*.55-uTime*.6+w.x*.2); vP=vec3(w.x,uTide+h+s,w.y); gl_Position=uVP*vec4(vP,1.); }`;
export const seaFS = HEAD + COMMON + SHADOW + LIGHT + `
in vec3 vP; in vec2 vU; out vec4 o; uniform sampler2D uSea,uTissue;
void main(){ vec2 e=vec2(1.5/112.,0.); float hx=texture(uSea,vU+e.xy).r-texture(uSea,vU-e.xy).r, hz=texture(uSea,vU+e.yx).r-texture(uSea,vU-e.yx).r; float h=texture(uSea,vU).r; vec2 q=vP.xz;
 vec2 f1=texture(uTissue,q*.045+vec2(uTime*.006,-uTime*.004)).xy, f2=texture(uTissue,q*.11-vec2(uTime*.009,uTime*.003)+f1*.1).xy; vec2 dn=vec2(f1.x-f2.x,f2.x-f1.y*.6-.1);
 vec3 N=normalize(vec3(-hx*.85-dn.x*.10-.04*cos(q.x*.42+uTime*.7),1.,-hz*.85-dn.y*.10)); float clot=smoothstep(.62,.80,f1.x*.7+f2.x*.5); float crest=smoothstep(.05,.7,h+length(vec2(hx,hz))*.6);
 vec3 alb=mix(vec3(.040,.0008,.0012),vec3(.20,.005,.005),crest); alb=mix(alb,vec3(.035,.002,.002),clot*.8); float rough=mix(.085,.34,clot); vec3 c=lit(vP,N,N,alb,vec3(.34,.006,.004),rough,1.,.10+crest*.6,.0);
 vec3 V=normalize(uCam-vP), R=reflect(-V,N); float fr=.03+.80*pow(1.-max(dot(N,V),0.),4.5);
 // The reflection of a red room in red liquid: only the light itself stays pale, and only as a glint.
 vec3 rf=mix(uFogLo*.6,uFogHi*1.25,smoothstep(.0,.9,R.y))*vec3(1.,.42,.36)+uKeyCol*vec3(1.,.55,.45)*smoothstep(.985,.999,dot(R,uKeyDir))*2.2; c=c*vec3(1.,.55,.5)*.8+rf*(fr+.10)*(1.-.75*clot); c+=vec3(.55,.012,.006)*pow(1.-max(dot(N,V),0.),3.)*.20; c+=vec3(.5,.01,.005)*max(uPulseNow,0.)*.06*(1.+uStress*2.); o=vec4(fog(c,vP),1.); }`;

// ---- Particle blood: screen-space fluid -------------------------------------------------------
export const dropVS = HEAD + `layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform mat4 uV,uP; uniform float uR,uLag; out vec2 q; out vec3 vC; flat out float vR; flat out float vS;
void main(){ vec2 c=vec2((gl_VertexID&1)*2-1,(gl_VertexID>>1)*2-1); vec4 v=uV*vec4(aA.xyz+aB.xyz*uLag,1.); vec3 vv=mat3(uV)*aB.xyz; float sp=length(vv.xy); float st=1.+min(sp*.30,3.2); vec2 d=sp>.4?normalize(vv.xy):vec2(0,1); float r=uR*mix(.42,1.25,aB.w)*mix(.35,1.,aA.w)/pow(st,.55); vec2 p=vec2(c.x,c.y*st)*r; p=vec2(d.y,-d.x)*p.x+d*p.y; q=c; vC=v.xyz+vec3(p,0.); vR=r; vS=aA.w; gl_Position=uP*vec4(vC,1.); }`;
export const dropDepthFS = HEAD + `in vec2 q; in vec3 vC; flat in float vR; uniform mat4 uP; uniform sampler2D uDepth; uniform vec2 uRes; uniform vec2 uNF; out float o;
float lin(float d){ return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-(d*2.-1.)*(uNF.y-uNF.x)); }
void main(){ float r=dot(q,q); if(r>1.) discard; float z=vC.z+sqrt(1.-r)*vR; if(-z>lin(texture(uDepth,gl_FragCoord.xy/uRes).r)+.02) discard; o=-z; vec4 c=uP*vec4(vC.xy,z,1.); gl_FragDepth=c.z/c.w*.5+.5; }`;
export const dropThickFS = HEAD + `in vec2 q; in vec3 vC; flat in float vR; uniform sampler2D uDepth; uniform vec2 uRes; uniform vec2 uNF; out vec4 o;
float lin(float d){ return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-(d*2.-1.)*(uNF.y-uNF.x)); }
void main(){ float r=dot(q,q); if(r>1.) discard; if(-vC.z>lin(texture(uDepth,gl_FragCoord.xy/uRes).r)+.05) discard; o=vec4(sqrt(1.-r)*vR*2.); }`;
/** Narrow-range filter: smooths the surface without letting near drops smear over far ones. */
export const dropBlurFS = HEAD + `in vec2 uv; uniform sampler2D uZ; uniform vec2 uDir; uniform float uPx; out float o;
void main(){ float z=texture(uZ,uv).r; if(z<=0.){ o=0.; return; } float sr=clamp(uPx/z,1.5,26.); float sum=z,w=1.; const float th=.11; for(int i=1;i<=11;i++){ float f=float(i)/11.; float g=exp(-f*f*2.3); vec2 d=uDir*f*sr; float a=texture(uZ,uv+d).r,b=texture(uZ,uv-d).r; bool ka=a>0.&&a<z+th,kb=b>0.&&b<z+th; if(ka){ sum+=max(a,z-th)*g; w+=g; } if(kb){ sum+=max(b,z-th)*g; w+=g; } } o=sum/w; }`;
export const dropShadeFS = HEAD + COMMON + SHADOW + LIGHT + `
in vec2 uv; out vec4 o; uniform sampler2D uZ,uThick,uScene; uniform vec2 uPx2,uTan; uniform mat4 uIV;
vec3 pos(vec2 u){ float z=texture(uZ,u).r; return vec3((u*2.-1.)*uTan*z,-z); }
void main(){ float z=texture(uZ,uv).r; vec3 sc=texture(uScene,uv).rgb; if(z<=0.){ o=vec4(sc,1.); return; } vec3 p=pos(uv);
 vec3 px=pos(uv+vec2(uPx2.x,0)),mx=pos(uv-vec2(uPx2.x,0)),py=pos(uv+vec2(0,uPx2.y)),my=pos(uv-vec2(0,uPx2.y)); vec3 dx=px-p,d2=p-mx; if(px.z==0.||abs(d2.z)<abs(dx.z)&&mx.z!=0.) dx=d2; vec3 dy=py-p,d3=p-my; if(py.z==0.||abs(d3.z)<abs(dy.z)&&my.z!=0.) dy=d3;
 vec3 n=normalize(cross(dx,dy)); if(!(dot(n,n)>.5)||(px.z==0.&&mx.z==0.)||(py.z==0.&&my.z==0.)) n=vec3(0,0,1); if(n.z<0.) n=-n; n=normalize(n+vec3(0,0,.12)); vec3 N=normalize(mat3(uIV)*n), P=(uIV*vec4(p,1.)).xyz; float th=texture(uThick,uv).r;
 // Beer-Lambert: haemoglobin eats green and blue long before red.
 vec3 tr=exp(-th*vec3(5.5,62.,70.)); vec3 bg=texture(uScene,uv+n.xy*.018*min(th*4.,1.)).rgb; vec3 body=lit(P,N,N,vec3(.20,.0045,.0045),vec3(.62,.012,.008),.09,1.,exp(-th*9.)*.9+.06,1.); float edge=smoothstep(.004,.030,th); vec3 c=mix(sc,fog(body,P)+bg*tr*.45,edge); o=vec4(c,1.); }`;

// ---- Thin-film solver ---------------------------------------------------------------------------
/** Lubrication equation for a viscous film on a vertical wall: dh/dt + d(M h^3)/dy = sources,
 *  with surface tension and lateral drainage into the grooves of the tissue. Runs for the cavity
 *  wall (toroidal in height) and again, with other settings, for the camera lens. */
export const filmFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uH,uTissue; uniform vec2 uTexel; uniform float uDt,uLens,uTime,uCamY,uPrevY,uGoreLo,uGoreHi,uDrain; uniform vec4 uSrc[28]; uniform int uN; uniform vec2 uSpan; // metres covered by the grid
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float wy(float v,float c){ float y=v*40.; return y+40.*floor((c-y)/40.+.5); }
float mob(vec2 u){ vec4 t=texture(uTissue,uLens>.5?u*vec2(1.7,1.):u*vec2(3.,1.)); return uLens>.5?.35+1.1*t.x:.25+1.25*t.w*t.x*1.6; }
float flux(float h,vec2 u){ float k=max(h-(uLens>.5?.16*(.5+texture(uTissue,u*2.3).x):.045),0.); return min(mob(u)*k*k*(uLens>.5?5.5:11.),.42*k/max(uDt/(uSpan.y*uTexel.y),1e-5)); }
void main(){ float h=texture(uH,uv).r; vec2 X=vec2(uTexel.x,0),Y=vec2(0,uTexel.y); float y=0.,g=0.;
 if(uLens<.5){ y=wy(uv.y,uCamY); g=mix(uGoreLo,uGoreHi,clamp((y-uCamY)/40.+.5,0.,1.)); if(abs(y-wy(uv.y,uPrevY))>1.){ float f=texture(uTissue,vec2(uv.x*5.,uv.y*.4)).w, l=texture(uTissue,vec2(uv.x*2.+.3,uv.y*.35)).x, m=texture(uTissue,vec2(uv.x*11.,uv.y*.2+.6)).x; float s0=clamp((f*.55+l*.45+m*.45-.92+g*.30)*2.2,0.,.95); for(int i=0;i<uN;i++){ vec4 q=uSrc[i]; float dx=abs(uv.x-q.x); dx=min(dx,1.-dx)*uSpan.x; float below=q.y-y; if(below<-.4) continue; float len=5.+13.*fract(q.x*37.3); float wd=(.16+.32*q.z)*(1.+.5*sin(below*1.7+q.x*90.))*mix(1.,.35,below/len)+.25*(f-.5); s0=max(s0,(.95-.5*below/len)*smoothstep(wd,wd*.45,dx)*smoothstep(len,len*.92,below)); } o=vec4(s0,0,0,1); return; } }
 float up=texture(uH,uv+Y).r, dn=texture(uH,uv-Y).r, l=texture(uH,uv-X).r, r=texture(uH,uv+X).r; if(uLens>.5&&uv.y+uTexel.y>1.) up=0.;
 float dt=uDt/(uSpan.y*uTexel.y); h+=(flux(up,uv+Y)-flux(h,uv))*dt;
 float lap=l+r+up*.5+dn*.5-3.*h; h+=lap*(uLens>.5?.10:.045);
 // Drain sideways into grooves: this is what splits a sheet into rivulets.
 float tl=texture(uTissue,(uv-X*2.)*vec2(4.,1.)).x,tr=texture(uTissue,(uv+X*2.)*vec2(4.,1.)).x; float s=(tr-tl)*1.5*(1.-uLens); float a=s>0.?-s*h:0., b=s<0.?s*h:0.; float inL=max((tr-tl)*1.5*(1.-uLens),0.)*l; h+=clamp(inL*.25-abs(s)*h*.25,-.08,.08);
 for(int i=0;i<uN;i++){ vec4 q=uSrc[i]; vec2 d; if(uLens>.5){ d=(uv-q.xy)*uSpan; float rr=length(d)/q.z; h+=q.w*smoothstep(1.,.35,rr)*(.7+.6*hash(q.xy+floor(atan(d.x,d.y)*2.))); } else { d.x=abs(uv.x-q.x); d.x=min(d.x,1.-d.x)*uSpan.x; d.y=(y-q.y); float rr=length(vec2(d.x,d.y*.8)); h+=q.z*smoothstep(.55,.0,rr)*uDt*(2.2+4.5*q.w); } }
 if(uLens<.5){ float seep=smoothstep(.78,.98,texture(uTissue,uv*vec2(7.,2.)+vec2(.13,.31)).x*.72+.30*texture(uTissue,uv*vec2(3.,1.)).x+.22*g); h+=seep*uDt*(.25+.9*g); }
 h*=1.-uDrain*uDt; o=vec4(clamp(h,0.,1.7),0,0,1); }`;

export const gradFS = HEAD + `in vec2 uv; uniform sampler2D uT; uniform float uB; layout(location=0) out vec4 o; void main(){ vec2 e=vec2(1./512.,0.); vec4 x=texture(uT,uv+e)-texture(uT,uv-e), y=texture(uT,uv+e.yx)-texture(uT,uv-e.yx); o=(uB>.5?vec4(x.z,y.z,x.w,y.w):vec4(x.x*3.,y.x*3.,x.y,y.y))*.9+.5; }`;

// ---- Post ---------------------------------------------------------------------------------------
export const aoFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uDepth; uniform vec2 uTan,uNF; uniform vec2 uRes;
float lin(float d){ return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-(d*2.-1.)*(uNF.y-uNF.x)); }
vec3 P(vec2 u){ float z=lin(texture(uDepth,u).r); return vec3((u*2.-1.)*uTan*z,-z); }
void main(){ vec3 p=P(uv); if(-p.z>90.){ o=vec4(1.,-p.z,0,1); return; } vec2 e=1./uRes; vec3 a=P(uv+vec2(e.x,0))-p,b=p-P(uv-vec2(e.x,0)); vec3 dx=abs(a.z)<abs(b.z)?a:b; a=P(uv+vec2(0,e.y))-p; b=p-P(uv-vec2(0,e.y)); vec3 dy=abs(a.z)<abs(b.z)?a:b; vec3 n=normalize(cross(dx,dy));
 ivec2 q=ivec2(gl_FragCoord.xy)&3; float ph=float((q.x*5+q.y*11+((q.x^q.y)&1)*7)&15)*.3927+.1, occ=0.; const float R=1.15; float pr=R/(-p.z*uTan.y)*.5; for(int i=0;i<11;i++){ float t=(float(i)+.5)/11.; float an=ph+float(i)*2.39996; vec2 u=uv+vec2(cos(an)*uTan.y/uTan.x,sin(an))*pr*t; vec3 v=P(u)-p; float d=dot(v,v); occ+=max(dot(v,n)-.02-.004*-p.z,0.)/(d+.06)*smoothstep(R*R*1.4,0.,d); } o=vec4(clamp(1.-occ*.30,0.,1.),-p.z,0,1); }`;
export const aoBlurFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uA; uniform vec2 uDir; void main(){ vec2 c=texture(uA,uv).rg; float s=c.r,w=1.; s*=.001; w*=.001; for(int i=0;i<8;i++){ vec2 q=texture(uA,uv+uDir*(float(i)-3.5)).rg; float g=exp(-abs(q.g-c.g)*3./(.2+c.g*.05)); s+=q.r*g; w+=g; } o=vec4(s/w,c.g,0,1); }`;
/** Light shafts: march the shadow map through drifting plasma haze. */
export const volFS = HEAD + COMMON + `in vec2 uv; out vec4 o; uniform sampler2D uDepth; uniform sampler2DShadow uShadow; uniform mat4 uShadowM,uIV; uniform vec2 uTan,uNF;
float lin(float d){ return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-(d*2.-1.)*(uNF.y-uNF.x)); }
void main(){ float z=lin(texture(uDepth,uv).r); vec3 d=mat3(uIV)*vec3((uv*2.-1.)*uTan,-1.); float L=length(d); d/=L; float far=min(z*L,34.); float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uTime*7.3); const int N=18; float st=far/float(N); vec3 acc=vec3(0); float mu=dot(d,uKeyDir); float ph=.10+.9*pow(max(mu*.5+.5,0.),5.); for(int i=0;i<N;i++){ vec3 p=uCam+d*(float(i)+j)*st; vec4 q=uShadowM*vec4(p,1.); vec3 s=q.xyz*.5+.5; float v=(any(lessThan(s.xy,vec2(0.)))||any(greaterThan(s.xy,vec2(1.))))?.6:texture(uShadow,s); float n=noise(p*.33+vec3(0,-uTime*.22,uTime*.05))*.75+.35*noise(p*1.1-vec3(0,uTime*.4,0)); acc+=v*n*n*uKeyCol*ph*st; vec3 l=uLamp-p; float ld=dot(l,l); float cn=smoothstep(.80,.97,dot(-normalize(l),uLampDir)); acc+=vec3(1.,.9,.8)*cn*n*st*.55/(1.+ld*.10); } o=vec4(acc*.017,1.); }`;
export const composeFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uScene,uAO,uVol; void main(){ vec3 c=texture(uScene,uv).rgb; float a=texture(uAO,uv).r; c*=mix(vec3(a*a*.55+a*.45)*vec3(1.,.92,.92)+vec3(.05,0.,0.)*(1.-a),vec3(1.),smoothstep(.8,3.,dot(c,vec3(.33)))); c+=texture(uVol,uv).rgb; o=vec4(c,1.); }`;
export const downFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform float uFirst; vec3 s(vec2 d){ vec3 c=min(texture(uT,uv+d*uPx).rgb,vec3(24.)); if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(1.3,4.5,l)/(1.+l*.08); } return c; } void main(){ vec3 c=s(vec2(0))*.25; c+=(s(vec2(1,1))+s(vec2(-1,1))+s(vec2(1,-1))+s(vec2(-1,-1)))*.125; c+=(s(vec2(2,0))+s(vec2(-2,0))+s(vec2(0,2))+s(vec2(0,-2)))*.0625; o=vec4(c,1.); }`;
export const upFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; void main(){ vec3 c=texture(uT,uv).rgb*.25; c+=(texture(uT,uv+uPx*vec2(1,0)).rgb+texture(uT,uv-uPx*vec2(1,0)).rgb+texture(uT,uv+uPx*vec2(0,1)).rgb+texture(uT,uv-uPx*vec2(0,1)).rgb)*.125; c+=(texture(uT,uv+uPx).rgb+texture(uT,uv-uPx).rgb+texture(uT,uv+uPx*vec2(1,-1)).rgb+texture(uT,uv+uPx*vec2(-1,1)).rgb)*.0625; o=vec4(c,1.); }`;
export const finalFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uScene,uBloom,uLens; uniform float uTime,uPulseNow,uStress,uRush,uFade,uWhite,uDrown,uHurt,uAspect; uniform vec2 uRes; uniform vec3 uTint;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 aces(vec3 x){ const mat3 A=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x=A*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081); return clamp(B*x,0.,1.); }
void main(){ vec2 c=uv-.5; vec2 u=uv; float beat=max(uPulseNow,0.)*uStress; u=.5+c*(1.-.007*beat);
 vec2 e=vec2(1./512.,1./288.); float h=texture(uLens,uv).r; vec2 g=vec2(texture(uLens,uv+vec2(e.x,0)).r-texture(uLens,uv-vec2(e.x,0)).r,texture(uLens,uv+vec2(0,e.y)).r-texture(uLens,uv-vec2(0,e.y)).r); float lens=smoothstep(.05,.22,h); u-=g*.10*lens;
 if(uDrown>0.) u+=vec2(sin(uv.y*13.+uTime*3.),cos(uv.x*11.+uTime*2.6))*.010*uDrown;
 float ca=(.0010+.0035*uStress*uStress+.012*uRush)*dot(c,c)*4.; vec3 col=vec3(0); if(uRush>.01){ float n=hash(gl_FragCoord.xy+uTime); for(int i=0;i<10;i++){ float t=(float(i)+n)/10.*uRush*.16; vec2 q=.5+(u-.5)*(1.-t); col+=vec3(texture(uScene,q+c*ca).r,texture(uScene,q).g,texture(uScene,q-c*ca).b); } col*=.1; } else col=vec3(texture(uScene,u+c*ca).r,texture(uScene,u).g,texture(uScene,u-c*ca).b);
 col+=texture(uBloom,u).rgb*.17;
 // Blood on the lens: absorb, then a glint off its curved edge.
 if(lens>0.){ vec3 tr=exp(-h*vec3(1.1,8.5,9.5)); vec3 n=normalize(vec3(-g*7.,1.)); float sp=pow(max(dot(n,normalize(vec3(.35,.65,.6))),0.),42.); col=mix(col,col*tr*1.05+vec3(.05,.0015,.001)*h,lens)+vec3(1.,.72,.68)*sp*lens*.30; }
 col*=uTint; float vg=smoothstep(1.05,.22,length(c*vec2(mix(1.,uAspect,.35),1.))*1.12); col*=mix(.16+.84*vg,1.,.18); col=mix(col,col*vec3(1.,.28,.26)+vec3(.05,0.,0.),(1.-vg)*(.35*uStress+.35*beat+uHurt*.7));
 if(uDrown>0.){ col=mix(col,vec3(.13,.002,.002)*(1.1+.6*sin(uv.y*6.+uTime*2.))+col*vec3(.55,.02,.015),uDrown); }
 col=aces(col*1.06); col=pow(col,vec3(1./2.2)); col=mix(col,vec3(1.,.985,.965),uWhite); col*=1.-uFade; col+=(hash(uv*uRes+fract(uTime)*91.)-.5)*.026*(1.-uWhite); o=vec4(col,dot(col,vec3(.299,.587,.114))); }`;
export const fxaaFS = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; void main(){ vec4 m=texture(uT,uv); float n=texture(uT,uv+vec2(0,uPx.y)).a,s=texture(uT,uv-vec2(0,uPx.y)).a,e=texture(uT,uv+vec2(uPx.x,0)).a,w=texture(uT,uv-vec2(uPx.x,0)).a; float lo=min(m.a,min(min(n,s),min(e,w))),hi=max(m.a,max(max(n,s),max(e,w))); if(hi-lo<max(.035,hi*.09)){ vec3 b=(texture(uT,uv+uPx*vec2(.0,1.)).rgb+texture(uT,uv-uPx*vec2(.0,1.)).rgb+texture(uT,uv+uPx*vec2(1.,0.)).rgb+texture(uT,uv-uPx*vec2(1.,0.)).rgb)*.25; o=vec4(clamp(m.rgb+(m.rgb-b)*.28,0.,1.),1.); return; } float nw=texture(uT,uv+uPx*vec2(-1,1)).a,ne=texture(uT,uv+uPx).a,sw=texture(uT,uv-uPx).a,se=texture(uT,uv+uPx*vec2(1,-1)).a; vec2 d=vec2(-((nw+ne)-(sw+se)),((nw+sw)-(ne+se))); float r=max((nw+ne+sw+se)*.03125,.0078125); d=clamp(d/(min(abs(d.x),abs(d.y))+r),-8.,8.)*uPx; vec3 a=.5*(texture(uT,uv+d*(1./3.-.5)).rgb+texture(uT,uv+d*(2./3.-.5)).rgb); vec3 b=a*.5+.25*(texture(uT,uv-d*.5).rgb+texture(uT,uv+d*.5).rgb); float l=dot(b,vec3(.299,.587,.114)); o=vec4(l<lo||l>hi?a:b,1.); }`;

/** Ambient plasma: dust, platelets and stray droplets that give the air depth. */
export const moteVS = HEAD + `uniform mat4 uVP; uniform vec3 uCam; uniform float uTime,uPxH,uRise; out float vA; out float vK; float h(float n){ return fract(sin(n)*43758.5453); }
void main(){ float i=float(gl_VertexID); vec3 r=vec3(h(i),h(i+17.3),h(i+91.7)); vec3 B=vec3(26.,22.,26.); vec3 p=r*B; p.y+=uTime*(.25+.5*h(i+5.))*(h(i+3.)<.3?-3.:1.)+uRise; p.x+=sin(uTime*.4+i)*.6; p.z+=cos(uTime*.33+i*1.7)*.6; p=uCam+mod(p-uCam,B)-B*.5; gl_Position=uVP*vec4(p,1.); float d=gl_Position.w; float s=mix(.008,.03,pow(h(i+31.),4.)); gl_PointSize=clamp(s*uPxH/max(d,.2),1.,14.); vA=smoothstep(.4,2.,d)*smoothstep(12.,6.,d)*clamp(s*uPxH/max(d,.2),0.,1.); vK=h(i+3.)<.3?1.:0.; }`;
export const moteFS = HEAD + `in float vA,vK; out vec4 o; uniform vec3 uKeyCol; void main(){ vec2 q=gl_PointCoord*2.-1.; float a=smoothstep(1.,.2,dot(q,q))*vA; vec3 c=mix(uKeyCol*.5+vec3(.1,.03,.02),vec3(.5,.01,.01),vK); o=vec4(c*a*.55,a*.25*vK); }`;
