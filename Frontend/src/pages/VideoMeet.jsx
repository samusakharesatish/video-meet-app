import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import io from "socket.io-client";
import server from "../environment";

const server_url = server;

const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];

if (import.meta.env.VITE_TURN_URL) {
  iceServers.push({
    urls: import.meta.env.VITE_TURN_URL,
    username: import.meta.env.VITE_TURN_USERNAME || "",
    credential: import.meta.env.VITE_TURN_CREDENTIAL || "",
  });
}

const peerConfigConnections = { iceServers };

function RemoteVideo({ stream }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      className="w-full bg-black rounded"
    />
  );
}

export default function VideoMeet() {
  const { url: roomId } = useParams();
  const navigate = useNavigate();
  const socketRef = useRef();
  const socketIdRef = useRef();
  const connectionsRef = useRef({});

  const localVideoRef = useRef();
  const previewVideoRef = useRef();
  const screenStreamRef = useRef(null);

  const [username, setUsername] = useState("");
  const [askUsername, setAskUsername] = useState(true);

  const [videos, setVideos] = useState([]);
  const [messages, setMessages] = useState([]);
  const [message, setMessage] = useState("");

  const [video, setVideo] = useState(true);
  const [audio, setAudio] = useState(true);
  const [screen, setScreen] = useState(false);

  const [showChat, setShowChat] = useState(false); // ✅ NEW

  useEffect(() => {
    getPermissions();
  }, []);

  const getPermissions = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      window.localStream = stream;

      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.log(err);
    }
  };

  useEffect(() => {
    if (!askUsername && window.localStream && localVideoRef.current) {
      localVideoRef.current.srcObject = window.localStream;
    }
  }, [askUsername]);

  const connectToSocketServer = () => {
    socketRef.current = io.connect(server_url);

    socketRef.current.on("signal", gotMessageFromServer);

    socketRef.current.on("connect", () => {
      socketRef.current.emit("join-call", roomId);
      socketIdRef.current = socketRef.current.id;

      socketRef.current.on("chat-message", (data, sender) => {
        setMessages((prev) => [...prev, { sender, data }]);
      });

      socketRef.current.on("user-left", (id) => {
        if (connectionsRef.current[id]) {
          connectionsRef.current[id].close();
          delete connectionsRef.current[id];
        }
        setVideos((videos) => videos.filter((v) => v.socketId !== id));
      });

      socketRef.current.on("user-joined", (id, clients) => {
        const connections = connectionsRef.current;
        clients.forEach((socketListId) => {
          if (connections[socketListId]) return;

          connections[socketListId] = new RTCPeerConnection(
            peerConfigConnections
          );

          connections[socketListId].onicecandidate = (event) => {
            if (event.candidate) {
              socketRef.current.emit(
                "signal",
                socketListId,
                JSON.stringify({ ice: event.candidate })
              );
            }
          };

          connections[socketListId].ontrack = (event) => {
            let stream = event.streams[0];

            setVideos((prev) => {
              const exists = prev.find((v) => v.socketId === socketListId);
              if (exists) {
                return prev.map((v) =>
                  v.socketId === socketListId ? { ...v, stream } : v
                );
              } else {
                return [...prev, { socketId: socketListId, stream }];
              }
            });
          };

          if (window.localStream) {
            window.localStream.getTracks().forEach((track) => {
              connections[socketListId].addTrack(track, window.localStream);
            });
          }
        });

        if (id === socketIdRef.current) {
          for (let id2 in connections) {
            if (id2 === socketIdRef.current) continue;

            connections[id2].createOffer().then((description) => {
              connections[id2].setLocalDescription(description).then(() => {
                socketRef.current.emit(
                  "signal",
                  id2,
                  JSON.stringify({ sdp: connections[id2].localDescription })
                );
              });
            });
          }
        }
      });
    });
  };

  const stopMediaTracks = () => {
    window.localStream?.getTracks().forEach((track) => track.stop());
    window.localStream = null;
  };

  const closeAllConnections = () => {
    Object.values(connectionsRef.current).forEach((pc) => pc?.close());
    connectionsRef.current = {};
  };

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      closeAllConnections();
      stopMediaTracks();
    };
  }, []);

  const gotMessageFromServer = (fromId, message) => {
    const connections = connectionsRef.current;
    if (fromId === socketIdRef.current || !connections[fromId]) return;

    let signal = JSON.parse(message);

    if (signal.sdp) {
      connections[fromId]
        .setRemoteDescription(new RTCSessionDescription(signal.sdp))
        .then(() => {
          if (signal.sdp.type === "offer") {
            return connections[fromId].createAnswer().then((description) =>
              connections[fromId].setLocalDescription(description).then(() => {
                socketRef.current.emit(
                  "signal",
                  fromId,
                  JSON.stringify({
                    sdp: connections[fromId].localDescription,
                  })
                );
              })
            );
          }
        })
        .catch((err) => console.error("SDP signaling error:", err));
    }

    if (signal.ice && connections[fromId].remoteDescription) {
      connections[fromId]
        .addIceCandidate(new RTCIceCandidate(signal.ice))
        .catch((err) => console.error("ICE candidate error:", err));
    }
  };

  const handleVideo = () => {
    const videoTrack = window.localStream?.getVideoTracks()?.[0];
    if (videoTrack) {
      videoTrack.enabled = !video;
    }
    setVideo(!video);
  };

  const handleAudio = () => {
    const audioTrack = window.localStream?.getAudioTracks()?.[0];
    if (audioTrack) {
      audioTrack.enabled = !audio;
    }
    setAudio(!audio);
  };

  const stopScreenShare = () => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    const cameraTrack = window.localStream?.getVideoTracks()?.[0];
    if (cameraTrack) {
      for (let id in connectionsRef.current) {
        let sender = connectionsRef.current[id]
          .getSenders()
          .find((s) => s.track?.kind === "video");
        sender?.replaceTrack(cameraTrack);
      }
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = window.localStream;
      }
    }
    setScreen(false);
  };

  const handleScreen = async () => {
    if (!screen) {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        screenStreamRef.current = stream;
        let screenTrack = stream.getTracks()[0];

        for (let id in connectionsRef.current) {
          let sender = connectionsRef.current[id]
            .getSenders()
            .find((s) => s.track?.kind === "video");

          sender?.replaceTrack(screenTrack);
        }

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        screenTrack.onended = stopScreenShare;
        setScreen(true);
      } catch (err) {
        console.error("Screen share error:", err);
      }
    } else {
      stopScreenShare();
    }
  };

  const handleEndCall = () => {
    socketRef.current?.disconnect();
    closeAllConnections();
    stopMediaTracks();
    navigate("/");
  };

  const sendMessage = () => {
    if (!message.trim()) return;
    socketRef.current.emit("chat-message", message.trim(), username);
    setMessage("");
  };

  const connect = () => {
    if (!username.trim()) return;
    setUsername(username.trim());
    setAskUsername(false);
    connectToSocketServer();
  };

  // ================= UI =================
  if (askUsername) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-gray-900 text-white gap-4 px-4">
        <h2 className="text-2xl font-semibold">Join Meeting</h2>

        <input
          className="px-4 py-2 rounded bg-gray-800 border border-gray-600 w-full max-w-sm"
          placeholder="Enter username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />

        <button onClick={connect} className="bg-red-500 px-6 py-2 rounded w-full max-w-sm">
          Join
        </button>

        <video
          ref={previewVideoRef}
          autoPlay
          muted
          playsInline
          className="w-full max-w-sm rounded mt-4 bg-black"
        />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-gray-900 text-white">
      {/* HEADER */}
      <div className="p-4 flex justify-between bg-gray-800">
        <h1>{username}</h1>

        <div className="flex gap-2">
          <button
            onClick={() => setShowChat(!showChat)}
            className="bg-blue-600 px-3 py-1 rounded md:hidden"
          >
            Chat
          </button>

          <button onClick={handleEndCall} className="bg-red-600 px-4 py-2 rounded">
            Leave
          </button>
        </div>
      </div>

      {/* MAIN */}
      <div className="flex flex-1 overflow-hidden relative">
        
        {/* VIDEO */}
        <div className="flex-1 p-2 md:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 md:gap-4 overflow-auto">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full bg-black rounded"
          />

          {videos.map((v) => (
            <RemoteVideo key={v.socketId} stream={v.stream} />
          ))}
        </div>

        {/* CHAT */}
        <div className={`
          fixed md:static bottom-0 right-0
          w-full md:w-80
          h-[70%] md:h-auto
          bg-gray-800
          flex flex-col
          border-l border-gray-700
          transform transition-transform duration-300
          ${showChat ? "translate-y-0" : "translate-y-full md:translate-y-0"}
        `}>
          <div className="p-3 font-semibold border-b border-gray-700">Chat</div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {messages.map((m, i) => (
              <div key={i}>
                <strong>{m.sender}:</strong> {m.data}
              </div>
            ))}
          </div>

          <div className="p-3 flex gap-2 border-t border-gray-700">
            <input
              className="flex-1 px-3 py-2 rounded bg-gray-700"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            />
            <button onClick={sendMessage} className="bg-red-500 px-4 rounded">
              Send
            </button>
          </div>
        </div>
      </div>

      {/* CONTROLS */}
      <div className="p-4 flex flex-wrap justify-center gap-2 md:gap-4 bg-gray-800">
        <button onClick={handleVideo} className="bg-gray-700 px-4 py-2 rounded">
          {video ? "Camera Off" : "Camera On"}
        </button>

        <button onClick={handleAudio} className="bg-gray-700 px-4 py-2 rounded">
          {audio ? "Mic Off" : "Mic On"}
        </button>

        <button onClick={handleScreen} className="bg-indigo-600 px-4 py-2 rounded">
          Share Screen
        </button>
      </div>
    </div>
  );
}