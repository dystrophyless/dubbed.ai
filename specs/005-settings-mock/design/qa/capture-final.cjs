const {createRequire}=require('node:module');
const req=createRequire(process.cwd()+'/package.json');
const {chromium}=req('playwright');
const AxeBuilder=req('@axe-core/playwright').default;
const fs=require('node:fs');
const path=require('node:path');
const out=__dirname;
const report=[];
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 for(const width of [1440,390,430]) for(const lang of ['en','ru']){
  const ctx=await browser.newContext({viewport:{width,height:width===1440?900:844},permissions:['microphone'],baseURL:'http://localhost:4181'});
  await ctx.addInitScript(l=>localStorage.setItem('dubbed.language',l),lang);
  const p=await ctx.newPage(); const suffix=`${lang}.${width}`;
  async function shot(id,axe=true){
   await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(350);
   const filename=`${id}.${suffix}.png`;await p.screenshot({path:path.join(out,filename),fullPage:true});
   const metrics=await p.evaluate(()=>({url:location.pathname,scroll:document.documentElement.scrollWidth,width:innerWidth,h1:[...document.querySelectorAll('h1')].filter(x=>x.getBoundingClientRect().height>0).map(x=>x.textContent),actions:[...document.querySelectorAll('[data-testid=card-add],[data-testid=mic-test],[data-testid=profile-save],[data-testid=credits-buy],[data-testid=password-submit]')].map(x=>({id:x.dataset.testid,text:x.textContent,rect:JSON.parse(JSON.stringify(x.getBoundingClientRect()))}))}));
   const a=axe?await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).exclude('[data-testid=state-switcher]').exclude('.ui-tlc__label--out').analyze():null;
   report.push({id,lang,width,filename,...metrics,violations:a?.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});
   fs.writeFileSync(path.join(out,'capture-results.json'),JSON.stringify(report,null,2));console.log(filename,metrics.scroll,a?.violations.length??'unscanned');
  }
  try{
   await p.goto('/settings?demo=reset,signin');await p.getByTestId(width===1440?'settings-profile':'section-list').waitFor();await shot('S1-index');
   await p.goto('/settings/profile');await p.getByTestId('profile-identity').waitFor();await shot('S2-profile');
   await p.locator('#profile-name').fill('Alex Morgan');await p.locator('#profile-name').blur();await shot('S2-dirty');
   await p.getByTestId('profile-save').click();await p.getByTestId('profile-save').waitFor({state:'hidden'});
   await p.goto('/settings/account');await p.getByTestId('account-summary').waitFor();await shot('S3-account');
   await p.getByTestId(width===1440?'password-open':'password-row').click();await p.getByTestId('password-dialog').waitFor();await shot('S3-password');
   await p.getByTestId('password-submit').click();await shot('S3-password-errors');await p.keyboard.press('Escape');
   await p.getByTestId(width===1440?'delete-open':'delete-row').click();await p.getByTestId('delete-summary').waitFor();await shot('S3-delete');await p.keyboard.press('Escape');
   await p.goto('/settings/payment');await p.getByTestId('payment-summary').waitFor();await shot('S4-empty');
   await p.getByTestId('card-add').click();await p.getByTestId('card-setup-save').waitFor();await shot('S6-provider');
   await p.getByRole('radio',{name:/0002/}).check();await p.getByTestId('card-setup-save').click();await p.getByTestId('card-default').waitFor();await shot('S4-saved');
   await p.goto('/credits');await p.getByTestId('credits-buy').waitFor();await shot('S8-credits');
   await p.getByTestId('credits-buy').click();await p.locator('[data-testid=credits-notice][data-kind=card-declined]').waitFor();await shot('S8-declined');
   await p.getByTestId('credits-buy').click();await p.getByTestId('checkout-pay').waitFor();await shot('S9-checkout');
   await p.goto('/settings/microphone');await p.getByTestId('mic-test').waitFor();await shot('S5-idle');
   await p.evaluate(()=>navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Denied','NotAllowedError')));await p.getByTestId('mic-test').click();await p.getByTestId('mic-blocked').waitFor();await shot('S5-blocked');
   if(width!==430){await p.goto('/settings/account');await p.getByTestId(width===1440?'delete-open':'delete-row').click();await p.getByTestId('delete-summary').waitFor();await p.getByTestId('delete-confirm').click();await p.waitForURL('**/sign-in');await shot('S7-deleted');
    await p.goto('/sign-up');await p.getByTestId('auth-submit').waitFor();await shot('S10-signup');
    await p.locator('input[type=email]').fill(`qa-${lang}-${width}@example.test`);await p.locator('input[type=password]').fill('correct-horse-1');await p.getByTestId('auth-submit').click();await p.getByTestId('auth-demo-code').waitFor();const code=(await p.getByTestId('auth-demo-code').textContent()).replace(/\D/g,'');await p.locator('input').first().pressSequentially(code);await p.waitForURL('**/sign-up/microphone');await shot('S10-welcome');}
  }catch(e){report.push({lang,width,error:e.stack,url:p.url()});fs.writeFileSync(path.join(out,'capture-results.json'),JSON.stringify(report,null,2));console.log('ERROR',suffix,e.message);}
  await ctx.close();
 }
 await browser.close();
})();
