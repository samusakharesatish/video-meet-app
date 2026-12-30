let IS_PROD = import.meta.env.PROD;
const server = IS_PROD ?
    "https://video-meet-app-llp3.onrender.com" :

    "http://localhost:8080"


export default server;