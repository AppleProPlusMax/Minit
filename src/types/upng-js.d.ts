declare module 'upng-js' {
  interface UPNGModule {
    encode(
      imgs: ArrayBuffer[],
      w: number,
      h: number,
      cnum: number,
      dels?: number[]
    ): ArrayBuffer
  }
  const UPNG: UPNGModule
  export default UPNG
}
