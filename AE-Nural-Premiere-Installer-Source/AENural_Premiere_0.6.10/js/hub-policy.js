(function(root,factory){var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(typeof window!=='undefined')window.HubPolicy=api;else root.HubPolicy=api;}(this,function(){
'use strict';
function origin(url){var u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw new Error('A secure HTTPS URL is required.');return u.origin;}
function trusted(url,base){if(origin(url)!==origin(base))throw new Error('Website address is not trusted.');return url;}
function newer(a,b){if(!/^\d+\.\d+\.\d+$/.test(a)||!/^\d+\.\d+\.\d+$/.test(b))throw new Error('Invalid release version.');var x=a.split('.').map(Number),y=b.split('.').map(Number);for(var i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i];}return false;}
function release(r,current,base){if(!r||!newer(r.version,current))return null;if(r.hub_id!=='aenural-premiere-captions'||!/^[a-f0-9]{64}$/i.test(r.sha256)||!Number.isInteger(r.size)||r.size<1||r.size>268435456)throw new Error('Invalid update manifest.');trusted(r.download_url,base);return r;}
return {origin:origin,trusted:trusted,newer:newer,release:release};
}));
