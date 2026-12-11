// Fictional landscape, not georeferenced. No imported real-world data.
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const smooth=t=>t*t*(3-2*t);
function hash(x,z,s){let n=Math.imul(x,374761393)^Math.imul(z,668265263)^Math.imul(s,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;}
function noise(x,z,s){let i=Math.floor(x),j=Math.floor(z),a=smooth(x-i),b=smooth(z-j);return (hash(i,j,s)*(1-a)+hash(i+1,j,s)*a)*(1-b)+(hash(i,j+1,s)*(1-a)+hash(i+1,j+1,s)*a)*b;}
export function height(x,z,s){const edge=Math.hypot(x/5200,z/5200);let a=noise(x/1700,z/1700,s),b=noise(x/650,z/650,s+1),c=noise(x/210,z/210,s+2);return -36+clamp(1.12-edge,0,1)*(55+240*a*a+90*b+22*c);}
export function shade(x,z,h,s){let a=noise(x/330,z/330,s+8),b=noise(x/35,z/35,s+9);if(h<5)return [0.49+b*.1,0.48+b*.09,0.30+b*.05];if(h>215)return [0.35+b*.12,0.38+b*.11,0.34+b*.10];return [0.17+a*.18+b*.045,0.30+a*.15+b*.055,0.18+a*.10+b*.035];}
