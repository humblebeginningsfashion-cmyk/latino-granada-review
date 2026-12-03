import http from 'node:http';
import {createHash,createDecipheriv} from 'node:crypto';
import { readFile } from 'node:fs/promises';
const port=Number(process.env.PORT||4317);
const allowedOrigin=process.env.REVIEW_ORIGIN||process.env.RENDER_EXTERNAL_URL||'http://127.0.0.1:'+port;
function credential(){
 if(process.env.OPENAI_API_KEY)return process.env.OPENAI_API_KEY;
 const [iv,tag,wrapped]=process.env.VOICE_ENVELOPE.split('.').map(v=>Buffer.from(v,'base64'));
 const decipher=createDecipheriv('aes-256-gcm',Buffer.from(process.env.VOICE_WRAP,'base64'),iv);
 decipher.setAuthTag(tag);
 return Buffer.concat([decipher.update(wrapped),decipher.final()]).toString('utf8');
}
const apiKey=credential();
const pages=new Map([['/','Barberia.html'],['/Hebra-de-Oro.html','Hebra-de-Oro.html'],['/Barberia.html','Barberia.html'],['/BarberMarket.html','BarberMarket.html']]);
const html=await readFile(new URL('Hebra-de-Oro.html',import.meta.url),'utf8');
const jewelry=JSON.parse(html.match(/<script id="catalog" type="application\/json">(.*?)<\/script>/s)[1]);
const catalog={oro:JSON.stringify(jewelry),barberia:'Las solicitudes se envían por WhatsApp al finalizar la selección de estilo, día y hora. Latino debe confirmar disponibilidad y precio. Corte clásico $40.000, corte y barba $50.000, corte y tinte $60.000 COP.',mercado:'Máquina profesional $320.000, cuchillas de repuesto $25.000, tijeras de corte $78.000. Kemei KM-2296 $101.600, Wahl Designer $210.000, Kemei KM-2299 $65.000, Wahl Peanut $285.000, cuchillas Dorco $11.950, cuchilla Wahl $82.000, cepillo de masaje $5.150 COP. Cuidado natural Spartan: aceite 15 ml $23.000, champú artesanal 125 ml $29.000 y kit de barba $115.000 COP. Precios de referencia, sin inventario confirmado.'};
const publicPages=new Map();
const media=new Map();
for(const file of new Set(pages.values())){
 const original=await readFile(new URL(file,import.meta.url),'utf8');
 const compact=original.replace(/data:(image\/jpeg|audio\/mpeg);base64,([A-Za-z0-9+/=]+)/g,(_,type,encoded)=>{
  const bytes=Buffer.from(encoded,'base64');
  const id='/media/'+createHash('sha256').update(bytes).digest('hex').slice(0,24)+(type==='image/jpeg'?'.jpg':'.mp3');
  media.set(id,{bytes,type});return id
 });
 publicPages.set(file,compact);
}

let recent=[];
http.createServer(async(req,res)=>{
  const reply=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))};
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET'&&/^\/media\/[a-f0-9]{24}\.(jpg|mp3)$/.test(path)){
      let bytes;try{bytes=await readFile(new URL('.'+path,import.meta.url))}catch{return reply(404,{})}
      res.writeHead(200,{'Content-Type':path.endsWith('.jpg')?'image/jpeg':'audio/mpeg','Content-Length':bytes.length,'Cache-Control':'public,max-age=86400'});return res.end(bytes)
    }
    if(req.method==='GET'&&media.has(path)){const {bytes,type}=media.get(path);res.writeHead(200,{'Content-Type':type,'Content-Length':bytes.length,'Cache-Control':'public,max-age=86400'});return res.end(bytes)}
    if(req.method==='GET'&&pages.has(path)){
      const page=publicPages.get(pages.get(path));
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex','Referrer-Policy':'strict-origin-when-cross-origin'});return res.end(page);
    }
    if(!['/api/ayuda','/api/voz'].includes(req.url)||req.method!=='POST')return reply(404,{});
    if(req.headers.origin!==allowedOrigin)return reply(403,{});
    let raw='';for await(const part of req){raw+=part;if(raw.length>3000)return reply(413,{})}
    const {page,q,lang,input,history}=JSON.parse(raw);
    if(req.url==='/api/ayuda'&&(!Object.hasOwn(catalog,page)||typeof q!=='string'||!q.trim()||q.length>350))return reply(400,{});
    recent=recent.filter(t=>Date.now()-t<60000);
    if(recent.length>=8)return reply(429,{});
    recent.push(Date.now());
    if(req.url==='/api/voz'){
      if(typeof input!=='string'||!input.trim()||input.length>1800)return reply(400,{});
      const speech=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',signal:AbortSignal.timeout(40000),headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'cedar',input,instructions:(lang==='en'?'Speak fluent English with the warmth of a bilingual Colombian concierge.':'Habla español colombiano con acento natural de Cali, sin exagerar.' )+' Warm professional masculine delivery, measured pace.',response_format:'mp3'})});
      if(!speech.ok)return reply(502,{});
      res.writeHead(200,{'Content-Type':'audio/mpeg'});return res.end(Buffer.from(await speech.arrayBuffer()));
    }
    const upstream=await fetch('https://api.openai.com/v1/responses',{method:'POST',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},body:JSON.stringify({model:'gpt-4.1-mini',store:false,max_output_tokens:200,instructions:page==='oro'?('You guide shoppers at Hebra de Oro in '+(lang==='en'?'English':'Colombian Spanish')+'. Recommend only these concept bracelets with mock COP prices: '+catalog.oro+'. Proposed 18K beads, adjustable sliding cord. Wrist 13–22 cm. Cord colors black, cocoa, sand. Help phrase custom requests for workshop review. No transactions, confirmed purity, stock, delivery promises, or quotes. Direct customers to customize and add to bag.'): (lang==='en'?'Answer briefly in English. ':'Responde brevemente en español colombiano. ')+'Guía de una demo de '+page+'. Catálogo de ejemplo: '+catalog[page]+' Orienta al visitante a los controles de la página. No tienes acceso a la agenda ni al carrito. No confirmes operaciones ni inventes datos.',input:[...(Array.isArray(history)?history:[]).slice(-2).flatMap(turn=>typeof turn?.q==='string'&&typeof turn.a==='string'?[{role:'user',content:turn.q.slice(0,220)},{role:'assistant',content:turn.a.slice(0,420)}]:[]),{role:'user',content:q}]})});
    if(!upstream.ok)return reply(502,{});
    const result=await upstream.json();
    const answer=result.output.flatMap(row=>row.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join(' ');
    return reply(answer?200:502,{answer});
  }catch{return reply(503,{})}
}).listen(port,process.env.RENDER==='true'?'0.0.0.0':'127.0.0.1');
