// Copie dans l'appli ce qu'elle partage avec le site : code (plantes, calendrier, climat, synchronisation…), thème et polices.
// À lancer avant de tester l'appli ou de construire l'APK : node appli/preparer.mjs
// Les copies (www/js/commun, www/css/theme.css, www/polices) ne sont pas suivies par git : on modifie toujours les originaux dans potager/.
import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const site = join(ici, '..', 'potager'), www = join(ici, 'www');
const cible = join(www, 'js', 'commun');
const COMMUNS = ['util.js', 'icones.js', 'plantes.js', 'climat.js', 'calendrier.js', 'soleil.js', 'app.js', 'synchro.js', 'terrain.js', 'jardin.js'];

rmSync(cible, { recursive: true, force: true });
mkdirSync(cible, { recursive: true });
for (const f of COMMUNS) copyFileSync(join(site, 'js', f), join(cible, f));
copyFileSync(join(site, 'css', 'theme.css'), join(www, 'css', 'theme.css'));
cpSync(join(site, 'polices'), join(www, 'polices'), { recursive: true });
console.log(`${COMMUNS.length} fichiers communs, le thème et les polices copiés dans appli/www.`);
