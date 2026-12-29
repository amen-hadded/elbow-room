# Third-party work

`js/noms.bin` holds the weights of **PP-MobileSeg Tiny**, a network that names what is in a picture. It comes from [PaddleSeg](https://github.com/PaddlePaddle/PaddleSeg), in the version converted and distributed by OpenMMLab in [MMSegmentation](https://github.com/open-mmlab/mmsegmentation), and was trained on the ADE20K dataset. Licence: [Apache 2.0](Apache-2.0.txt).

Changed here: the weights are stored on 8 bits, and the 150 classes are grouped into 8 families. The code that runs the network (`js/nommer.js`, `js/noyau.js`) was rewritten for this project, following the published description of the model.

Everything else in this repository is under the [MIT licence](../LICENSE).
