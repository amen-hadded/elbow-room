# Pousse-murs

Attrape le mur du fond de ta pièce et pousse : la pièce s'agrandit en direct dans l'image de la caméra. Les meubles restent à leur place, le sol et les côtés s'allongent, la lumière baisse vers le fond.

## Lancer

Double-clique sur `Lancer.bat`. La page s'ouvre sur http://localhost:8801. Garde la fenêtre noire ouverte pendant que tu joues.

Il faut Python 3 et Chrome ou Edge à jour. Rien à installer, rien à télécharger. Aucune image ne quitte l'appareil.

## Avec la webcam

1. Place la caméra pour qu'elle voie le mur du fond, avec ses coins si possible, puis clique sur **Ouvrir ma caméra**.
2. Clique sur **Je sors**, et quitte le champ sans toucher la caméra. Elle apprend la pièce vide, puis bipe deux fois.
3. Reviens, attrape le mur avec la souris et pousse.
4. À partir de là, bouge la caméra comme tu veux : tourne-la, avance, porte-la à la main. Le mur poussé reste à sa place dans la pièce.

Si la caméra regarde ailleurs, la vraie image revient ; dès qu'elle revoit le mur du fond, il reprend sa place tout seul. S'il ne revient pas, montre-lui le mur comme au départ. En dernier recours : **Refaire le fond**.

Le programme cherche lui-même les arêtes de la pièce. Quand des meubles cachent le bas du mur, il coupe devant eux, et ils reculent avec le mur. Si la coupe traverse un meuble, **Cadre** permet de placer les quatre bords et d'avancer ou reculer le cadre.

## Avec un téléphone Android

Le téléphone doit accepter la réalité augmentée de Google (ARCore) et avoir Chrome.

1. Sur l'ordinateur, clique sur **Avec mon téléphone** et scanne le code. Les deux appareils doivent être sur le même Wi-Fi.
2. Chrome dit que la connexion n'est pas privée : c'est l'adresse de ton ordinateur. Touche **Paramètres avancés**, puis **Continuer**.
3. Touche **Pousser un mur chez moi**, tiens le téléphone debout et montre le mur du fond.
4. Balaie doucement la pièce en faisant un pas de côté : le sol, les deux côtés, le plafond. Il n'y a aucun coin à viser. Un cadre jaune apparaît quand le mur est trouvé.
5. Quand l'écran dit **Attrape le mur du fond et pousse**, pousse et marche.

Si tu secoues fort le téléphone, la vraie image peut revenir. Montre le mur du fond : dès qu'il le reconnaît, il reprend sa place.

Si Windows demande la permission pour Python, accepte pour les réseaux privés. Sinon, le téléphone ne trouvera pas la page.

Un téléphone sans ARCore peut servir de webcam : pose-le contre quelque chose, choisis **Ouvrir ma caméra**, laisse-le apprendre la pièce vide, puis prends-le en main.

## Ce qui donne un beau résultat

- Un mur du fond dont on voit au moins un morceau entre les meubles, avec des choses dessus : cadres, étagères, prises. Un mur tout nu donne peu de repères.
- Avec la webcam : montrer dès le départ tout ce que tu veux agrandir, et garder les meubles à distance du bas de l'image.
- Au téléphone : montrer le haut, le bas et les côtés, changer de place pendant le balayage, et garder la même lumière. Si tu allumes une lampe, recommence. La webcam, elle, s'adapte.

## Ce qui reste difficile

- Un miroir, une grande vitre ou une télévision allumée sur le mur du fond.
- Avec la webcam, un meuble collé au mur recule avec lui : elle ne mesure pas les distances.
- Une table ou une chaise que le bord du cadre traverse : elle paraît coupée, ou en double quand la caméra bouge.
- Un grand virage très rapide de la caméra : le mur peut glisser une seconde avant de se recaler.
- Un vêtement de la couleur de ce qui est derrière, ou une main qui passe très vite : le contour devient flou, avec parfois un petit trou.
- Au téléphone, une main qui bouge vite devant le mur est en partie coupée.
- L'eau qui arrive tout juste au niveau d'une table : son bord est moins net.
- Ce que la caméra n'a jamais vu est inventé à partir de ce qui l'entoure.
- Le mode webcam a été essayé dans une vraie chambre, caméra posée. La caméra qui bouge n'a été essayée, jusqu'ici, que sur des films simulés de deux pièces, avec tremblements, flou, objectif déformant et lumière qui change. Le nouveau mode téléphone a été essayé sur un film de 64 secondes pris avec un vrai téléphone dans une vraie chambre, puis rejoué sur un ordinateur ; pas encore en direct sur le téléphone.

## Commandes

| Geste | Effet |
| --- | --- |
| Tirer le mur, le mètre jaune ou la molette | pousser le mur, jusqu'à 4 m |
| Tirer l'échelle blanche | faire monter l'eau (pièce d'essai seulement) |
| Flèches, 0 | pousser au clavier, tout remettre |
| Espace, ou « Voir le vrai mur » | comparer avec la vraie pièce |
| Photo, Filmer | garder l'image ou une vidéo dans Téléchargements, à l'endroit et non en miroir |
| H | cacher les commandes |

## Dans le dossier

| Fichier | Rôle |
| --- | --- |
| `js/app.js` | écrans, gestes, cadence |
| `js/moteur.js`, `js/nuanceurs.js` | relevé de la pièce et image finale, sur la carte graphique |
| `js/completer.js`, `js/lumiere.js` | ce qu'il y a derrière les meubles, et la lumière quand le mur recule |
| `js/fixe.js`, `js/lignes.js`, `js/cadre.js`, `js/cadreur.js` | webcam : pièce vide, gens devant le mur, arêtes, cadre |
| `js/suivi.js`, `js/reperage.js`, `js/carte.js`, `js/optique.js` | webcam : où est la caméra à chaque image, et ce que son objectif déforme |
| `js/telephone.js`, `js/etirer.js` | téléphone : déroulement, image finale |
| `js/cerveau.js`, `js/tenir.js`, `js/trouver.js`, `js/ajuster.js`, `js/aretes.js`, `js/solides.js` | téléphone : garder le mur à sa place, trouver la pièce, éviter les meubles |
| `js/nommer.js`, `js/noyau.js`, `js/noms.js`, `js/noms.bin` | téléphone : reconnaître mur, sol, tapis, personne, objet |
| `js/atelier.js`, `js/sol.js`, `js/flancs.js` | téléphone : fabriquer le sol et les murs neufs |
| `js/eau.js` | l'eau |
| `js/essai.js`, `essai/` | la pièce d'essai de l'accueil |
| `serveur.py` | sert la page à cet ordinateur, et au téléphone quand tu le demandes |
