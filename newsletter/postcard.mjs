import {readFileSync} from 'node:fs';

export const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const faces = "-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif";
const table = '<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"';

// Read once per process. Keep the art inside the email, without remote image requests.
const art = new Map(['lion','canal','bicycle','windmill'].map(name => [name, Object.freeze({
  filename:name+'.png', content_id:'aan-'+name+'@allaboutnetherlands.nl', content_type:'image/png',
  content:readFileSync(new URL('./art/'+name+'.png',import.meta.url),'base64'),
})]));

function thumbnail(src) {
  return `<img class="pic" src="${src}" width="60" alt="" style="display:block;width:60px;max-width:100%;height:auto;border:0;border-radius:4px">`;
}

function shortcut([when,name,,url,icon],image) {
  const href = escape(url);
  return `<tr><td class="rule" style="border-top:1px solid #dddacf;padding:13px 0">
    ${table}><tr>
      <td valign="middle" width="60" class="pic" style="width:60px"><a href="${href}" aria-label="${escape(name)}" style="display:block">${thumbnail(image(icon))}</a></td>
      <td valign="middle" class="gap" style="padding-left:14px;font-family:${faces}">
        <a href="${href}" class="ink" style="display:block;color:#11293e;text-decoration:none">
          <span class="soft" style="display:block;font-size:13px;line-height:19px;color:#475c6c">${escape(when)}</span>
          <strong class="name" style="display:block;font-size:17px;line-height:22px;letter-spacing:-.35px;padding-top:2px">${escape(name)}</strong>
        </a>
      </td>
      <td valign="middle" width="21" align="right" style="font-family:Arial,sans-serif;width:21px"><a class="soft" href="${href}" aria-label="${escape(name)}" style="color:#475c6c;display:block;font-size:21px;text-decoration:none;line-height:42px">→</a></td>
    </tr></table>
  </td></tr>`;
}

function headline({title,label},icon) {
  if (!icon) {
    const greeting = escape(title).replace(/!$/, '<span class="accent" style="color:#af480c">!</span>');
    return `<h1 class="ink" style="color:#11293e;font:bold 42px/46px Georgia,'Times New Roman',serif;letter-spacing:-1.7px;margin:0">${greeting}</h1>`;
  }
  return `${table}><tr>
    <td valign="middle" style="padding-right:12px;font-family:${faces}">
      <div class="accent" style="color:#af480c;font-size:13px;line-height:19px;font-weight:bold;margin-bottom:5px">${escape(label)}</div>
      <h1 class="ink" style="color:#11293e;font:bold 30px/33px Georgia,'Times New Roman',serif;letter-spacing:-1px;margin:0;text-wrap:balance">${escape(title)}</h1>
    </td>
    <td class="pic" valign="middle" width="60" style="width:60px">${thumbnail(icon)}</td>
  </tr></table>`;
}

function story([tag,name,detail,url],index,monthly) {
  const number = monthly ? String(index+1).padStart(2,'0')+' &nbsp;·&nbsp; ' : '';
  return `<tr><td class="rule" style="border-top:1px solid #dddacf;padding:16px 0;font-family:${faces};overflow-wrap:anywhere;word-break:break-word">
    <div class="accent" style="font-size:13px;line-height:19px;color:#af480c;font-weight:bold">${number}${escape(tag)}</div>
    <h2 style="margin:4px 0 5px;font:bold 18px/23px ${faces};letter-spacing:-.35px">
      <a class="ink" href="${escape(url)}" style="display:block;color:#11293e;text-decoration:none;text-wrap:balance">${escape(name)}&nbsp;→</a>
    </h2>
    <p class="soft" style="font-size:15px;line-height:22px;margin:0;color:#475c6c">${escape(detail)}</p>
  </td></tr>`;
}

export function postcard(kind,info,{site,brand,manage,stop,footer}) {
  const {subject,intro,rows,cta,preview=intro} = info;
  const attachments = [];
  function image(name) {
    const asset = art.get(name);
    attachments.push(asset);
    return 'cid:'+asset.content_id;
  }
  const welcome = kind === 'welcome';
  const monthly = kind === 'monthly';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escape(subject)}</title>
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark}
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table{border-spacing:0;mso-table-lspace:0pt;mso-table-rspace:0pt}
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media screen and (max-width:480px){
 .edge{padding:0!important}.card{border-radius:0!important}.inner{padding-left:20px!important;padding-right:20px!important}
}
@media screen and (max-width:360px){
 .inner{padding-left:15px!important;padding-right:15px!important}.pic{width:48px!important}.gap{padding-left:10px!important}.name{font-size:16px!important;line-height:21px!important}
}
@media (prefers-color-scheme:dark){
 .outer{background-color:#081321!important}.card{background-color:#0e2031!important}
 .ink{color:#fffcf2!important}.soft{color:#bed0de!important}.rule{border-color:#304355!important}.accent{color:#ffad69!important}
 .primary{background-color:#ff963e!important;color:#0e2234!important}
}
</style></head>
<body class="outer" style="padding:0;margin:0;background-color:#f0ede7;font-family:${faces}">
<div style="display:none;font-size:1px;color:transparent;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escape(preview)}${'&nbsp;&zwnj;'.repeat(50)}</div>
${table} class="outer" bgcolor="#f0ede7"><tr><td class="edge" align="center" style="padding:20px 8px">
<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" width="540"><tr><td><![endif]-->
${table} align="center" bgcolor="#fffaf1" class="card" style="max-width:540px;width:100%;border-radius:12px;background-color:#fffaf1;overflow:hidden;text-align:left">
<tr><td class="inner" style="padding:17px 26px">${table}>
<tr><td width="28" valign="middle"><img width="28" height="28" src="${image('lion')}" alt="" style="display:block;border:0"></td>
<td valign="middle" style="font-family:${faces};padding:0 10px"><a href="${site}/" class="ink" style="color:#11293e;font-size:17px;line-height:21px;letter-spacing:-.5px;font-weight:bold;text-decoration:none">${escape(brand)}</a></td>
<td align="right" width="24" valign="middle" style="width:24px"><table role="presentation" width="24" cellspacing="0" cellpadding="0" border="0"><tr><td height="5" bgcolor="#c54b43" style="line-height:5px;font-size:1px">&nbsp;</td></tr><tr><td height="5" bgcolor="#fffcf2" style="line-height:5px;font-size:1px">&nbsp;</td></tr><tr><td height="5" bgcolor="#345da3" style="line-height:5px;font-size:1px">&nbsp;</td></tr></table></td>
</tr></table></td></tr>
<tr><td><img width="540" src="${image('canal')}" alt="Dutch canal houses and an arched bridge at sunset" style="display:block;width:100%;max-width:540px;height:auto;border:0;color:#475c6c;font-size:14px"></td></tr>
<tr><td class="inner" style="padding:20px 26px 0;font-family:${faces}">
${headline(info,welcome ? null : image(monthly ? 'windmill' : 'bicycle'))}
<p class="soft" style="font-size:16px;line-height:23px;margin:${welcome ? 8 : 13}px 0 16px;color:#475c6c">${escape(intro)}</p>
${table}>${rows.map((row,i)=>welcome ? shortcut(row,image) : story(row,i,monthly)).join('')}</table>
${table} style="margin-top:7px"><tr><td class="primary" align="center" bgcolor="#ff963e" style="border-radius:8px;background-color:#ff963e">
<a class="primary" href="${escape(cta[1])}" style="display:block;padding:14px 10px;font-family:${faces};font-weight:bold;font-size:16px;line-height:22px;color:#0e2234;text-decoration:none;border-radius:8px">${escape(cta[0])} &nbsp;→</a>
</td></tr></table>
</td></tr>
<tr><td align="center" class="soft" style="color:#475c6c;font-family:${faces};font-size:13px;line-height:23px;padding:17px 12px 20px">
Runeward Labs &nbsp;·&nbsp; <a href="mailto:hello@runeward.io" class="soft" style="color:#475c6c;text-decoration:none">hello@runeward.io</a><br>
<a href="${escape(manage)}" class="soft" style="color:#475c6c;text-decoration:underline">Manage preferences</a> &nbsp;·&nbsp; <a href="${escape(stop)}" class="soft" style="color:#475c6c;text-decoration:underline">Unsubscribe</a>
<div style="font-size:12px;line-height:17px;padding-top:9px">${escape(footer)}</div>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return {html,attachments};
}
