'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');

test('a queued publication refuses corrected source and can follow unrelated work', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-checkpoint-'));
  const script = path.join(__dirname, 'i18n/publish-checkpoint.sh');
  const env = {...process.env, GIT_AUTHOR_NAME:'Fixture', GIT_COMMITTER_NAME:'Fixture', GIT_AUTHOR_EMAIL:'fixture@example.invalid', GIT_COMMITTER_EMAIL:'fixture@example.invalid'};
  const run = (args, cwd=dir) => {
    const result = spawnSync('git', args, {cwd, env, encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    return result.stdout.trim();
  };
  const clone = name => { run(['clone','remote', name]); return path.join(dir,name); };
  try {
    run(['init','--bare','-b','main','remote']);
    const editor = clone('editor');
    fs.writeFileSync(path.join(editor,'story.html'),'First report');
    fs.mkdirSync(path.join(editor,'i18n/segments'),{recursive:true});
    fs.writeFileSync(path.join(editor,'i18n/segments/es.json'),'{}');
    fs.writeFileSync(path.join(editor,'i18n/status.json'),'{}');
    run(['add','.'],editor);run(['commit','-m','Initial source'],editor);run(['push','origin','main'],editor);
    for (const [name,sourceChanged] of [['old-worker',true],['current-worker',false]]) {
      const worker=clone(name);
      fs.writeFileSync(path.join(worker,'i18n/segments/es.json'),'{"fixture":true}');
      fs.writeFileSync(path.join(editor,sourceChanged?'story.html':'README.md'),sourceChanged?'Correction':'Updated notes');
      run(['add','.'],editor);run(['commit','-m','Concurrent edit'],editor);run(['push','origin','main'],editor);
      const expected = run(['rev-parse','HEAD'],editor);
      const publication=spawnSync('bash',[script],{cwd:worker,env,encoding:'utf8'});
      assert.equal(publication.status,sourceChanged?1:0,publication.stderr);
      run(['fetch','origin'],editor);
      if (sourceChanged) assert.equal(run(['rev-parse','origin/main'],editor),expected);
      else assert.equal(run(['show','origin/main:i18n/segments/es.json'],editor),'{"fixture":true}');
      assert.equal(run(['show','origin/main:story.html'],editor),'Correction');
    }
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
