/// <reference path="../node_modules/pxt-core/built/pxtsim.d.ts"/>
/// <reference path="bridge-client.ts"/>

namespace pxsim {
  /** 実行のたびに呼ばれる */
  initCurrentRuntime = () => {
    resetEventHandlers();
    runtime.board = new Board();
  };

  export function board(): Board {
    return runtime.board as Board;
  }

  export class Board extends pxsim.BaseBoard {
    /** 停止したときに、登録されたイベントハンドラーが残らないようにする */
    kill() {
      resetEventHandlers();
      super.kill();
    }
  }
}

// 接続状態の表示
namespace pxsim {
  const CONNECT_COMMAND = `/connect 127.0.0.1:${BRIDGE_PORT}`;

  function renderStatus(connected: boolean) {
    const status = document.getElementById("status");
    const hint = document.getElementById("hint");
    if (!status || !hint) return;
    status.textContent = connected
      ? "Minecraft とつながっています"
      : "Minecraft とつながっていません";
    status.className = connected ? "on" : "off";
    hint.hidden = connected;
    const code = document.getElementById("command");
    if (code) code.textContent = CONNECT_COMMAND;
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderStatus(isMinecraftConnected());
    onStatusChange(renderStatus);
  });
}
