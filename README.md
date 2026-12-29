# Elbow Room

Grab the back wall of your room and push. The room gets deeper, live, in the camera image: the floor, the ceiling and the side walls stretch, the furniture stays where it is, and the light fades towards the far end. You can also let the water in.

![A living room in the camera image: the back wall slides away, water rises, then everything goes back](docs/push.webp)

**[Try it in your browser](https://amen-hadded.github.io/elbow-room/)** with Chrome or Edge. It opens on a small computed room, the one above; a button then switches to your own camera. There is nothing to install, and no camera image ever leaves your device.

The interface is in French for now, where the app is called *Pousse-murs*, "wall pusher".

## Where it stands

This is work in progress, published as it is.

| | State |
|---|---|
| The computed room | Works |
| A webcam that stays still | Works, tried in a real bedroom |
| A webcam that moves | Works on simulated films; not good enough yet in a real room |
| An Android phone in the hand | Not good enough yet: slow, the wall drifts, and the start is tedious. This is what I am working on now |

## Run it on your computer

On Windows, open `Lancer.bat`. Elsewhere, run this in the folder:

```
python serveur.py
```

It needs Python 3 and nothing else. The page opens on http://localhost:8801. *Avec mon téléphone* shows a code to scan: the phone then loads the page from your computer, over your own Wi-Fi. A detailed guide, in French, is in [LISEZMOI.md](LISEZMOI.md).

## How it works

Everything runs in the page, in JavaScript and WebGL 2, without any library and without any neural network.

1. **Learn the room.** With a webcam, it looks at the empty room for three seconds, then finds the edges of the back wall by itself. With a phone, ARCore gives the position of the camera and a rough distance map, and you sweep the room.
2. **Guess what was hidden.** A wall that moves back uncovers floor and walls that no camera has seen. They are rebuilt from what surrounds them: tiles are continued with their joints, plaster with its grain, and the light is computed again for the deeper room (`completer.js`, `lumiere.js`).
3. **Follow the camera.** For the webcam, the position is measured on the very image that is about to be drawn, so the wall is never late on the picture. A map of the room is refined in the background (`reperage.js`, `carte.js`), and the lens is straightened (`optique.js`).
4. **Keep people in front.** For each image, the program decides what stands in front of the wall by comparing the picture with the room it knows (`fixe.js`).

## Measured so far

On simulated films of two rooms, with hand shake, blur, a distorting lens and changing light, at 1280 pixels wide:

- the wall stays within 2 to 5 pixels of its place in ordinary moves; in a wide and very fast turn, the middle value is 10 pixels and the worst 46;
- 48 to 59 images per second on an integrated AMD Radeon 610M, while a camera gives 30.

A real room is harder than these films. No figure from a real moving camera is given here because none has been measured yet.

## What stays difficult

- A table or a chair crossed by the edge of the moving part looks cut, or doubled when the camera moves.
- A bare wall gives few landmarks to follow.
- A mirror, a large window or a lit television on the back wall.
- What the camera has never seen is invented from what surrounds it.

## Licence

[MIT](LICENSE)
