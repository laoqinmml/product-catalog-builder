const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const browserFlag = process.argv.indexOf('--browser');
const executablePath = browserFlag === -1 ? undefined : process.argv[browserFlag+1];
const near = (actual, expected, epsilon=.15) =>
  assert.ok(Math.abs(actual-expected)<epsilon, 'Expected '+actual+' within '+epsilon+' of '+expected);
const dimensions = locator => locator.evaluate(img=>{
  const {width,height}=img.getBoundingClientRect();
  const zoom=img.closest('section.sheet').currentCSSZoom || 1;
  return {width:width/zoom,ratio:width/height};
});

async function main() {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'catalog-editor-'));
  const source=path.join(temp,'Example Catalogue.html'), asset=path.join(temp,'fixture.svg');
  const target=source.replace('.html','-Editor.html'), exported=source.replace('.html','-Edited.html');
  let browser;
  try {
    const base='<!doctype html><html><head><meta charset="utf-8"><title>Catalogue fixture</title><style>'
      +'*{box-sizing:border-box}body{margin:0}.sheet{width:210mm;height:297mm;margin:auto;padding:20px;background:white}'
      +'.frame{width:300px;transform:scale(.9);transform-origin:top left}.scaled{display:block;width:100%;height:auto;scale:.8}'
      +'</style></head><body>'
      +[1,2,3].map(n=>'<section class="sheet" id="page-'+n+'"><h2>Product '+n+'</h2><p>Some details</p>'
      +'<div class="frame"><img class="scaled" src="fixture.svg" width="300" height="180"></div>'
      +'<footer>Page <span class="pn">'+n+'</span></footer></section>').join('')
      +'</body></html>';
    fs.writeFileSync(source,base);
    fs.writeFileSync(asset,'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#195067"/></svg>');
    execFileSync(process.env.PYTHON || 'python',[
      path.join(__dirname,'build_catalog_editor.py'),'--html',source,'--margins-mm','10','12','9','12'
    ],{stdio:'inherit'});
    assert.equal(fs.readFileSync(source,'utf8'),base);
    browser=await chromium.launch({headless:true,executablePath});
    const page=await browser.newPage({viewport:{width:1158,height:832},acceptDownloads:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(target).href);
    const width=page.locator('#ed-width'), img=page.locator('#page-2 img'), title=page.locator('#page-2 h2');
    assert.equal(await page.locator('.sheet:visible').count(),3);
    assert.equal(await page.locator('#page-1 .pn').getAttribute('data-editor-key'),null);
    await page.mouse.move(400,560);
    await page.mouse.wheel(0,1110);
    await page.waitForFunction(()=>document.querySelector('#ed-page').value==='2');
    await page.locator('#ed-zoom').selectOption('.5');
    await img.click();
    const initial=await dimensions(img);
    near(initial.width,216);
    near(Number(await width.inputValue()),216);
    await width.fill('193.5');
    await width.press('Enter');
    const changed=await dimensions(img);
    near(changed.width,193.5);
    near(changed.ratio,initial.ratio,.001);
    await page.locator('#ed-zoom').selectOption('fit');
    near((await dimensions(img)).width,193.5);
    await page.locator('#ed-undo').click();
    near((await dimensions(img)).width,216);
    await page.locator('#ed-redo').click();
    near((await dimensions(img)).width,193.5);
    await page.locator('.editor-guide-settings summary').click();
    await page.locator('#ed-guide-position').fill('38');
    await page.locator('#ed-guide-form button').click();
    assert.equal(await page.locator('.editor-guide-custom').count(),3);
    const sheet=page.locator('#page-2');
    const s=await sheet.boundingBox(), i=await img.boundingBox();
    const guideX=s.x+s.width*.38;
    await page.mouse.move(i.x+i.width/2,i.y+i.height/2);
    await page.mouse.down();
    await page.mouse.move(guideX+i.width/2,i.y+i.height/2+24);
    const guide=sheet.locator('.editor-smart-layer .editor-guide-x');
    assert.equal(await guide.evaluate(el=>el.style.left),'38%');
    await page.mouse.move(guideX+i.width/2+3,i.y+i.height/2+24);
    near((await img.boundingBox()).x,guideX,.25);
    await page.mouse.up();
    await title.click();
    await page.locator('#ed-text').fill('Revised product');
    await page.locator('#ed-apply').click();
    await page.reload();
    assert.equal(await title.textContent(),'Revised product');
    assert.equal(await page.locator('#page-2 .editor-guide-custom').count(),1);
    await img.click();
    near(Number(await width.inputValue()),193.5);
    const promise=page.waitForEvent('download');
    await page.locator('#ed-export').click();
    const download=await promise;
    assert.equal(download.suggestedFilename(),path.basename(exported));
    await download.saveAs(exported);
    const final=fs.readFileSync(exported,'utf8');
    assert.ok(!final.includes('data-editor-') && !final.includes('editor-active'));
    await page.goto(pathToFileURL(exported).href);
    assert.equal(await title.textContent(),'Revised product');
    const result=await dimensions(img);
    near(result.width,193.5);
    near(result.ratio,initial.ratio,.001);
    assert.ok(await img.evaluate(el=>el.complete && el.naturalWidth===300));
    assert.deepEqual(errors,[]);
    console.log('Catalogue editor QA passed: scrolling, sizing, aspect ratio, guides, snapping, history, draft and clean export.');
  } finally {
    await browser?.close();
    for (const file of [source,target,exported,asset]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
