# obshabitat.fr

Site d'OBS Habitat (lavage de vitres et films pour vitrage, Rouen) avec devis en ligne.

## Parcours
1. Le client remplit le questionnaire (`public/index.html`) : service, fenêtres, photos, coordonnées.
2. L'API (`netlify/functions/api.mjs` → `lib/core.mjs`) enregistre la demande, calcule un brouillon de devis avec la grille de tarifs, crée la fiche client et envoie un mail à Kamel.
3. Kamel vérifie le devis dans le back-office (`/admin`) et l'envoie.
4. Le client ouvre `/devis?t=…`, accepte le devis et réserve un créneau libre.
5. Kamel confirme sur WhatsApp depuis le back-office.

## Variables d'environnement (Netlify → Project configuration → Environment variables)
| Nom | Valeur |
|---|---|
| `ADMIN_PASSWORD` | mot de passe du back-office (choisi par Kamel) |
| `SMTP_PASS` | mot de passe de la boîte contact@obshabitat.fr |
| `SMTP_USER` | facultatif, par défaut `contact@obshabitat.fr` |
| `SITE_URL` | facultatif, par défaut `https://obshabitat.fr` |

Aucun secret dans le code : tout passe par ces variables.

## Données
Netlify Blobs, magasin `obs` : `demandes/`, `clients/`, `photos/`, `tokens/`, `config/grille`, `config/planning`, `config/entreprise`, `meta/compteur`.

## Tests locaux
```
node test/api.test.mjs        # parcours complet de l'API
node test/dev-server.mjs      # site + API sur http://localhost:8888 (mot de passe admin : test1234)
```
