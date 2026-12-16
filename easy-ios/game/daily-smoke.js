// Only appended to the simulator launcher. Exercise the same buttons as a fresh login.
window.checkDailySidebar = async function () {
  const find = selector => document.querySelector(selector);
  async function until(condition) {
    for (let i = 0; i < 190; i++) {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw Error('Daily panel did not respond');
  }
  async function tapVisible(button, label) {
    button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = button.getBoundingClientRect();
    for (const x of [rect.left+10,rect.left+rect.width/2]) {
      for (const y of [rect.top+10,rect.top+rect.height/2]) {
        if (!button.contains(document.elementFromPoint(x,y))) throw Error(label+' covered '+JSON.stringify(rect));
      }
    }
    button.click();
  }
  const before = find('#mute').getAttribute('aria-pressed');
  find('#mute').click();
  await until(() => find('#mute').getAttribute('aria-pressed') !== before);
  find('#mute').click();
  await until(() => find('#mute').getAttribute('aria-pressed') === before);
  find('#players').click();
  await until(() => find('#players').getAttribute('aria-pressed') === 'true');
  find('#gameDaily').click();
  await until(() => window.innerHeight > 180);
  await until(() => find('.daily-config-tabs button[aria-pressed="true"]'));
  if (!find('[data-enable="escort"]')) {
    const button = find('[data-add="escort"]');
    await tapVisible(button,'Task');
  }
  await until(() => find('[data-enable="escort"]')?.checked && !find('.daily-run').disabled);
  const start = find('.daily-run');
  await tapVisible(start,'Start');
  // The synthetic movie accepts an actual task-list command, then reports a closed event.
  await until(() => execution.state().active);
  await until(() => !execution.state().active && execution.state().results.escort === 'skipped');
  if (!execution.state().activity.some(item=>item.message.includes('押镖活动当前未开放'))) throw Error('No escort result');
  find('.daily-close').click();
  const result = await sendTask('NinjaQuiz',['stop','fixture']);
  if (result.status === 'stopped') find('#collapseSidebar').click();
};
