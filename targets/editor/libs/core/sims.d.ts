// Auto-generated from simulator. Do not edit.
declare namespace chat {
    /**
     * チャットに発言する
     * @param text 発言する内容, eg: "こんにちは"
     */
    //% blockId=chatSay block="チャットに %text と言う"
    //% shim=chat::sayAsync promise
    function say(text: string): void;

    /**
     * チャットで指定の言葉が言われたときに実行する
     * @param message 反応する言葉, eg: "こんにちは"
     * @param handler 実行する内容
     */
    //% blockId=chatOnMessage block="チャットで %message と言われたとき"
    //% shim=chat::onMessage
    function onMessage(message: string, handler: () => void): void;

}

// Auto-generated. Do not edit. Really.
