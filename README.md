# 🎤 Votação de Karaokê

App estático (HTML + CSS + JS) para rodar no GitHub Pages.

- `/` → página de votação (aberta pelo QR code)
- `/admin-registrar-cantores/` → admin: cadastra cantores, abre/fecha a votação e mostra o QR code

## Como funciona

O GitHub Pages não tem servidor e o `localStorage` só existe dentro de cada aparelho.
Por isso, **o navegador do admin funciona como servidor**: ele guarda cantores e notas
no `localStorage` dele e conversa com os celulares através de um broker MQTT público
(`broker.emqx.io`, via WebSocket seguro, gratuito e sem cadastro).

1. Abra o admin no notebook/tablet que ficará ligado durante o evento.
2. Cadastre os cantores.
3. Projete/imprima o QR code. O QR code é sempre o mesmo para esse navegador.
4. Quando alguém começar a cantar, clique em **🎤 Receber nota** ao lado do nome.
5. Todos os celulares mostram o cantor na hora e podem votar de 0 a 100 enquanto ele canta.
6. Quando a música acabar, clique em **⏹ Parar de receber notas**.
7. Cada celular vota uma vez por cantor; depois de encerrada, a votação do cantor não pode ser reaberta.
8. O ranking (média das notas) é atualizado ao vivo no admin e nos celulares.

## Publicar no GitHub Pages

```bash
git init
git add .
git commit -m "Votação karaokê"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/votacao-karaoke.git
git push -u origin main
```

No GitHub: **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.

O admin fica em `https://SEU_USUARIO.github.io/votacao-karaoke/admin-registrar-cantores/`.

## Cuidados

- A página do admin precisa ficar **aberta** (e com internet) durante o evento. Se fechar, os votos
  param de chegar, mas nada se perde: ao reabrir, tudo continua de onde parou.
- Use **sempre o mesmo navegador/aparelho** para o admin (os dados ficam nele).
- O endereço do admin não é protegido por senha (site estático não permite isso de verdade).
  Não divulgue o link do admin.
- O controle de "1 voto por celular" usa o `localStorage` do celular; quem limpar os dados do
  navegador ou usar aba anônima consegue votar de novo.
