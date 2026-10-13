// XorDev "LAUNCH" — https://x.com/XorDev/status/1950699117367189854
// Live: https://twigl.app?ol=true&ss=-OWSh2k1EKq6nAgIeszP  (twigl "geekest" mode: FC=gl_FragCoord, r=resolution, t=time, o=output)
// Commented version: https://www.shadertoy.com/view/wX3XW2
for(float i,z,d,f;i++<1e2;o+=vec4(3,1,d,z/f)/z){vec3 v=vec3(0,-2,7),p=z*normalize(FC.rgb*2.-r.xyx)+v,a=p;a.y*=.3;for(d=1.;d++<9.;)a-=.1*sin((a.zxy+t*v+d)*d)*p.y/d;z+=d=min(max(-p.y,length(a)-2.),f=.2+abs(length(a.xz-cos(a.zx*6.))+max(p.y/.1,-.6)))/8.;}o=tanh(o*o.a/1e3);
