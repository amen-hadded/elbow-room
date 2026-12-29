# Elbow Room

Grab the back wall of your room and push. The room gets deeper, live, in the camera image: the floor, the ceiling and the side walls stretch, the furniture stays where it is, and the light fades towards the far end. In the computed room, you can also let the water in.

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
| An Android phone in the hand | Rewritten. Works on a film recorded with the phone in a real, furnished bedroom and played back on a computer. The new version has not been tried live on the phone yet |

## Run it on your computer

On Windows, open `Lancer.bat`. Elsewhere, run this in the folder:

```
python serveur.py
```

It needs Python 3 and nothing else. The page opens on http://localhost:8801. *Avec mon téléphone* shows a code to scan: the phone then loads the page from your computer, over your own Wi-Fi. A detailed guide, in French, is in [LISEZMOI.md](LISEZMOI.md).

## How it works

Everything runs in the page, in JavaScript and WebGL 2, without any library. In the phone mode, a small neural network also names what is in the picture; it runs on the device too.

**With a webcam**

1. **Learn the room.** It looks at the empty room for three seconds, then finds the edges of the back wall by itself.
2. **Guess what was hidden.** A wall that moves back uncovers floor and walls that no camera has seen. They are rebuilt from what surrounds them: tiles are continued with their joints, plaster with its grain, and the light is computed again for the deeper room (`completer.js`, `lumiere.js`).
3. **Follow the camera.** The position is measured on the very image that is about to be drawn. A map of the room is refined in the background (`reperage.js`, `carte.js`), and the lens is straightened (`optique.js`).
4. **Keep people in front.** For each image, the program decides what stands in front of the wall by comparing the picture with the room it knows (`fixe.js`).

**With a phone**

1. **Find the wall.** You show the back wall and sweep the room; there is no corner to aim at. ARCore gives a rough position and a rough distance map. The program puts several of them together and looks for the box of the room, cutting in front of the furniture that stands against the wall (`trouver.js`, `ajuster.js`, `aretes.js`).
2. **Name things.** The network tells wall, floor, ceiling, rug, door, window, person and object apart, so that the new floor is not painted with the colours of a rug or a desk, and a hand stays in front (`nommer.js`, `noyau.js`).
3. **Hold the wall in place.** ARCore sometimes corrects itself all at once, and the wall would jump with it. The program keeps its own map of landmarks and corrects the position with it. After a violent shake it stops trusting the position, and puts the wall back when it recognises the room (`tenir.js`).
4. **Make the new surfaces.** The floor is laid again tile by tile, with the size and the joints found in the picture (`sol.js`, `flancs.js`), then everything is drawn in one pass (`etirer.js`).

## Measured so far

**Webcam mode.** On simulated films of two rooms, with hand shake, blur, a distorting lens and changing light, at 1280 pixels wide:

- the wall stays within 2 to 5 pixels of its place in ordinary moves; in a wide and very fast turn, the middle value is 10 pixels and the worst 46;
- 48 to 59 images per second on an integrated AMD Radeon 610M, while a camera gives 30.

A real room is harder than these films. No figure from a real moving webcam is given here because none has been measured yet.

**Phone mode.** On one 64-second film of a real bedroom, recorded with a Redmi Note 14 (images, positions and distance maps), then played back on a computer:

- the wall can be pushed about 23 to 25 seconds into the film, that is 4 to 7 seconds after the person starts to move;
- after four seconds of violent shaking, the wall came back by itself in 4 playbacks out of 4, within about two seconds, and then stayed within 8 centimetres of its place. That place is the one computed by the same program from the whole film, not measured with a ruler;
- drawing one image takes 2 ms at 1080 × 2400 on an integrated AMD Radeon 610M. The phone's own time has not been measured.

## What stays difficult

- A table or a chair crossed by the edge of the moving part looks cut, or doubled when the camera moves.
- A bare wall gives few landmarks to follow.
- A mirror, a large window or a lit television on the back wall.
- With a phone, a hand that moves fast in front of the wall is partly cut.
- With a phone, during a violent shake the enlarged room disappears until the wall is recognised again. There is no water in this mode yet.
- What the camera has never seen is invented from what surrounds it.

## Licence

[MIT](LICENSE), except the weights of the network, PP-MobileSeg Tiny, which are under Apache 2.0: see [licences](licences/README.md).
