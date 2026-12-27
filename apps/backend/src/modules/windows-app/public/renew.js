const file = document.getElementById('file'), go = document.getElementById('go'), say = document.getElementById('say');
file.onchange = () => { go.disabled = !file.files.length; say.textContent = ''; };
go.onclick = async () => {
  go.disabled = true; say.className = ''; say.textContent = 'Checking';
  try {
    const text = (await file.files[0].text()).trim();
    if (text.length > 20000) throw new Error('That is not the request file.');
    const reply = await fetch('/os/v1/renew-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request: text }) });
    const answer = await reply.json();
    if (!reply.ok) throw new Error(answer.error);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([answer.licence], { type: 'text/plain' })), download: 'smo-licence-answer.txt' });
    a.click();
    say.className = 'good'; say.textContent = `Done for ${answer.name}. Take smo-licence-answer.txt to the restaurant PC.`;
  } catch (error) { say.className = 'bad'; say.textContent = error.message === 'Failed to fetch' ? 'No connection. Try again.' : error.message; go.disabled = false; }
};
