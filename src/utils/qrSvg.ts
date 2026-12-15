import { renderSVG } from 'uqr'

export const renderAddressQrSvg = (address: string) =>
  renderSVG(address, {
    border: 2,
    ecc: 'M',
    pixelSize: 6,
    whiteColor: 'none',
    blackColor: '#f4f4f5'
  })
